import { matchKeywords, matchRoute, normalize } from "@/lib/automation/keyword";
import { renderText } from "@/lib/automation/variables";
import { waitHours } from "@/lib/automation/validate";
import type {
  ButtonConfig,
  CommentConfig,
  ConditionConfig,
  FlowGraph,
  FlowNode,
  HandoffConfig,
  KeywordConfig,
  MessageConfig,
  QuestionConfig,
  TagConfig,
  WaitConfig, LinkButton, RouterConfig} from "@/lib/automation/types";
import { GraphError } from "@/lib/meta/graph";
import { explainSendError } from "@/lib/meta/send";
import type {
  ActiveAutomation,
  ContactState,
  ConversationState,
  DispatchEvent,
  Execution,
  ExecutionContext,
  Messenger,
  Recipient,
  Repo,
} from "./types";

/**
 * Motor de execução das automações.
 *
 * Entradas:
 *  1. eventos processados (comentário / Direct) → inicia automações ou retoma
 *     uma execução que esperava resposta do contato;
 *  2. execuções cuja espera venceu (bloco Espera ou prazo de resposta).
 *
 * Regras de segurança aplicadas aqui (além da validação no editor):
 *  - modo de teste: só responde a contas listadas;
 *  - conversa com a equipe ou automação pausada na conversa: nada é enviado;
 *  - uma resposta privada por comentário (garantida pelo banco);
 *  - janela de 24 h conferida na hora do envio;
 *  - uma automação por evento; sem repetir para a mesma pessoa no mesmo post (24 h)
 *    ou no Direct (30 min);
 *  - falhas seguidas pausam a automação.
 */

export type EngineDeps = {
  repo: Repo;
  messenger: Messenger;
  now?: () => Date;
  random?: () => number;
  /** Endereço público para links rastreados (<base>/l/<codigo>). null = manda o link original. */
  linkBase?: string | null;
  newLinkCode?: () => string;
};
export type EngineSummary = { events: number; started: number; resumed: number; completed: number; waiting: number; failed: number; skipped: number };

const MAX_STEPS_PER_RUN = 50;
/** Conversa com a equipe volta para a automação depois deste tempo sem ação da equipe. */
export const TEAM_HOLD_MS = 24 * 3600_000;
const MAX_STEPS_TOTAL = 200;
const WINDOW_MS = 24 * 3600_000;
const FAILURE_LIMIT = 5;
const FAILURE_WINDOW_MS = 10 * 60_000;
/** Limite da Meta: continua tentando por até 24 h desde o primeiro bloqueio. */
const RATE_LIMIT_GIVE_UP_MS = 24 * 3600_000;

type Outcome =
  | { kind: "next"; handle: string }
  | { kind: "wait"; waitingFor: "reply" | "timer"; hours: number; resumeNode: string | null }
  | { kind: "end"; status: "completed" | "failed" | "skipped"; error?: string; rateLimited?: boolean };

export class Engine {
  private repo: Repo;
  private messenger: Messenger;
  private now: () => Date;
  private random: () => number;
  private graphs = new Map<string, FlowGraph | null>();
  private creds = new Map<string, { token: string; igUserId: string; rateLimitedUntil: string | null } | null>();
  /** Pausas da Meta descobertas nesta rodada (não chama de novo a mesma conta). */
  private limited = new Map<string, Date>();
  private linkBase: string | null;
  private newLinkCode: (() => string) | null;
  /** Contas cuja sequência de bloqueios já foi zerada nesta rodada. */
  private cleared = new Set<string>();
  readonly summary: EngineSummary = { events: 0, started: 0, resumed: 0, completed: 0, waiting: 0, failed: 0, skipped: 0 };

  constructor(deps: EngineDeps) {
    this.repo = deps.repo;
    this.messenger = deps.messenger;
    this.now = deps.now ?? (() => new Date());
    this.random = deps.random ?? Math.random;
    this.linkBase = deps.linkBase ?? null;
    this.newLinkCode = deps.newLinkCode ?? null;
  }

  async run(opts: { maxEvents?: number; maxDue?: number } = {}): Promise<EngineSummary> {
    const events = await this.repo.claimEventsForDispatch(opts.maxEvents ?? 100);
    for (const ev of events) {
      try {
        await this.dispatch(ev);
      } catch (err) {
        console.error("[motor] evento", ev.id, err instanceof Error ? err.message : err);
      }
    }
    const due = await this.repo.claimDueExecutions(opts.maxDue ?? 50);
    for (const ex of due) {
      try {
        await this.resumeDue(ex);
      } catch (err) {
        console.error("[motor] execução", ex.id, err instanceof Error ? err.message : err);
        await this.finish(ex, "failed", "Erro interno ao retomar.");
      }
    }
    return this.summary;
  }

  // ---------------------------------------------------------------- eventos
  async dispatch(ev: DispatchEvent): Promise<void> {
    if (ev.isEcho || !ev.contactId || (ev.kind !== "comentario" && ev.kind !== "mensagem")) return;
    this.summary.events++;
    const acc = await this.repo.accountByIgId(ev.workspaceId, ev.accountIgId);
    if (!acc) return;
    const conv = await this.repo.conversation(acc.id, ev.contactId);
    let teamUntil = this.teamHoldUntil(conv);
    // Passaram 24 h sem ação da equipe: a conversa volta para a automação.
    if (conv && !teamUntil && (conv.handler === "human" || conv.automationPaused)) {
      await this.repo.returnToAutomation(conv.id);
      teamUntil = null;
    }

    if (ev.kind === "mensagem") {
      const waiting = await this.repo.claimWaitingReply(ev.contactId);
      if (waiting) {
        if (teamUntil) return this.finish(waiting, "skipped", "A conversa passou para a equipe.");
        return this.resumeWithReply(waiting, ev);
      }
    }
    await this.start(ev, acc.id, ev.kind === "comentario" ? "comment" : "direct", teamUntil);
  }

  /** Até quando a conversa fica com a equipe (null = está com a automação). */
  private teamHoldUntil(conv: ConversationState | null): Date | null {
    if (!conv || (conv.handler !== "human" && !conv.automationPaused)) return null;
    const last = conv.lastTeamActivityAt ? new Date(conv.lastTeamActivityAt).getTime() : this.now().getTime();
    const until = last + TEAM_HOLD_MS;
    return until > this.now().getTime() ? new Date(until) : null;
  }

  private async start(ev: DispatchEvent, accountId: string, trigger: "comment" | "direct", teamUntil: Date | null) {
    const contact = await this.repo.contact(ev.contactId!);
    if (!contact) return;
    const autos = (await this.repo.activeAutomations(ev.workspaceId, trigger)).filter(
      (a) =>
        (!a.accountId || a.accountId === accountId) &&
        (trigger !== "comment" || !a.triggerConfig.mediaIds?.length || (ev.mediaId && a.triggerConfig.mediaIds.includes(ev.mediaId))),
    );

    for (const a of autos) {
      const graph = await this.graph(a.id, a.publishedVersion);
      if (!graph) continue;
      const trig = graph.nodes.find((n) => n.type === "trigger");
      const first = trig && this.target(graph, trig.key, "next");
      if (!first) continue;
      const text = ev.text ?? "";

      // Comentário/mensagem que a primeira palavra-chave descartaria: nem cria execução.
      if (this.discardedByFirstKeyword(graph, first, text)) continue;

      if (teamUntil) {
        const when = teamUntil.toISOString().slice(0, 16).replace("T", " ");
        await this.repo.createSkippedExecution({
          workspaceId: a.workspaceId, automationId: a.id, automationVersion: a.publishedVersion, accountId, contactId: contact.id,
          triggerEventId: ev.id,
          reason: `Conversa com a equipe: a automação volta a responder este contato em ${when} (UTC), 24 h após a última ação da equipe.`,
        });
        this.summary.skipped++;
        return;
      }

      if (a.testMode && !this.inTestList(a, contact)) {
        await this.repo.createSkippedExecution({
          workspaceId: a.workspaceId, automationId: a.id, automationVersion: a.publishedVersion, accountId, contactId: contact.id,
          triggerEventId: ev.id,
          reason: `Modo de teste: ${contact.username ? `@${contact.username}` : "este contato"} não está na lista de teste.`,
        });
        this.summary.skipped++;
        return; // uma automação por evento
      }

      const since = new Date(this.now().getTime() - (trigger === "comment" ? 24 * 3600_000 : 30 * 60_000)).toISOString();
      if (await this.repo.hasRecentExecution(a.id, contact.id, since, trigger === "comment" ? ev.mediaId : null)) continue;

      const context: ExecutionContext = {
        event: trigger, triggerText: text, lastText: text,
        commentId: ev.commentId, mediaId: ev.mediaId, privateReplyUsed: false,
      };
      const ex = await this.repo.createExecution({
        workspaceId: a.workspaceId, automationId: a.id, automationVersion: a.publishedVersion,
        accountId, contactId: contact.id, context, triggerEventId: ev.id, currentNodeKey: first,
      });
      if (!ex) return; // outra instância já iniciou para este evento
      this.summary.started++;
      await this.runFrom(ex, graph, a.id);
      return; // uma automação por evento
    }
  }

  private discardedByFirstKeyword(graph: FlowGraph, first: string, text: string): boolean {
    const n = graph.nodes.find((x) => x.key === first);
    if (n?.type === "keyword") {
      if (matchKeywords(text, n.config as KeywordConfig)) return false;
    } else if (n?.type === "router") {
      if (matchRoute(text, n.config as RouterConfig) >= 0) return false;
    } else return false;
    const alt = this.target(graph, n.key, "no_match");
    return !alt || graph.nodes.find((x) => x.key === alt)?.type === "end";
  }

  private inTestList(a: ActiveAutomation, c: ContactState): boolean {
    if (!c.username) return false;
    const u = c.username.toLowerCase();
    return a.testUsernames.some((t) => t.replace(/^@/, "").toLowerCase() === u);
  }

  // ---------------------------------------------------------------- retomadas
  private async resumeWithReply(ex: Execution, ev: DispatchEvent) {
    const graph = await this.graph(ex.automationId, ex.automationVersion);
    if (!graph || !(await this.repo.automationIsActive(ex.automationId))) return this.finish(ex, "skipped", "Automação pausada ou removida.");
    const node = graph.nodes.find((n) => n.key === ex.currentNodeKey);
    if (!node || (node.type !== "question" && node.type !== "button")) return this.finish(ex, "failed", "Bloco de espera não encontrado.");
    this.summary.resumed++;

    const text = ev.text ?? "";
    let handle = "answered";
    if (node.type === "question") {
      const cfg = node.config as QuestionConfig;
      if (cfg.saveAs?.trim() && text) await this.repo.setContactField(ex.contactId, cfg.saveAs.trim(), text.slice(0, 500));
    } else {
      const options = (node.config as ButtonConfig).options;
      const byPayload = ev.quickReplyPayload && /^\d+$/.test(ev.quickReplyPayload) ? Number(ev.quickReplyPayload) : -1;
      const idx = byPayload >= 0 && byPayload < options.length ? byPayload : options.findIndex((o) => normalize(o) === normalize(text));
      // Texto livre que não corresponde a nenhum botão segue pela saída "Sem resposta".
      handle = idx >= 0 ? `option_${idx}` : "no_reply";
    }
    await this.repo.logStep(ex.workspaceId, ex.id, {
      nodeKey: node.key, nodeType: node.type, status: "ok",
      detail: handle === "no_reply" ? `Respondeu com texto fora dos botões: "${text.slice(0, 80)}"` : `Contato respondeu: "${text.slice(0, 80)}"`,
    });
    ex.context = { ...ex.context, lastText: text };
    ex.currentNodeKey = this.target(graph, node.key, handle);
    if (!ex.currentNodeKey) return this.finish(ex, "completed");
    await this.runFrom(ex, graph, ex.automationId);
  }

  private async resumeDue(ex: Execution) {
    const graph = await this.graph(ex.automationId, ex.automationVersion);
    if (!graph || !(await this.repo.automationIsActive(ex.automationId))) return this.finish(ex, "skipped", "Automação pausada ou removida.");
    this.summary.resumed++;
    if (ex.waitingFor === "reply") {
      const node = graph.nodes.find((n) => n.key === ex.currentNodeKey);
      await this.repo.logStep(ex.workspaceId, ex.id, { nodeKey: node?.key ?? null, nodeType: node?.type ?? null, status: "ok", detail: "Sem resposta no prazo" });
      ex.currentNodeKey = node ? this.target(graph, node.key, "no_reply") : null;
      if (!ex.currentNodeKey) return this.finish(ex, "completed");
    }
    await this.runFrom(ex, graph, ex.automationId);
  }

  // ---------------------------------------------------------------- execução
  private async runFrom(ex: Execution, graph: FlowGraph, automationId: string) {
    for (let i = 0; i < MAX_STEPS_PER_RUN; i++) {
      if (!ex.currentNodeKey) return this.finish(ex, "completed");
      if (ex.stepCount >= MAX_STEPS_TOTAL) return this.finish(ex, "failed", "Passos demais nesta execução.");
      const node = graph.nodes.find((n) => n.key === ex.currentNodeKey);
      if (!node) return this.finish(ex, "failed", "Bloco não encontrado na versão publicada.");
      ex.stepCount++;

      const out = await this.exec(ex, graph, node);
      if (out.kind === "end") {
        await this.finish(ex, out.status, out.error);
        // Desistência por limite da Meta não é defeito da automação: não conta para a pausa automática.
        if (out.status === "failed" && !out.rateLimited) await this.circuitBreaker(automationId);
        return;
      }
      if (out.kind === "wait") {
        ex.currentNodeKey = out.resumeNode;
        if (!ex.currentNodeKey) return this.finish(ex, "completed");
        await this.repo.saveExecution(ex.id, {
          status: "waiting", waitingFor: out.waitingFor, currentNodeKey: ex.currentNodeKey, context: ex.context,
          resumeAt: new Date(this.now().getTime() + out.hours * 3600_000).toISOString(), stepCount: ex.stepCount,
        });
        this.summary.waiting++;
        return;
      }
      ex.currentNodeKey = this.target(graph, node.key, out.handle);
      await this.repo.saveExecution(ex.id, { currentNodeKey: ex.currentNodeKey, context: ex.context, stepCount: ex.stepCount });
    }
    // Não terminou nesta rodada: continua na próxima, sem prender a requisição.
    await this.repo.saveExecution(ex.id, {
      status: "waiting", waitingFor: "timer", resumeAt: this.now().toISOString(), currentNodeKey: ex.currentNodeKey, context: ex.context, stepCount: ex.stepCount,
    });
  }

  private async exec(ex: Execution, graph: FlowGraph, node: FlowNode): Promise<Outcome> {
    const log = (status: "ok" | "skipped" | "failed" | "waiting", detail: string) =>
      this.repo.logStep(ex.workspaceId, ex.id, { nodeKey: node.key, nodeType: node.type, status, detail });

    switch (node.type) {
      case "trigger":
        return { kind: "next", handle: "next" };

      case "keyword": {
        const ok = matchKeywords(ex.context.lastText, node.config as KeywordConfig);
        await log("ok", ok ? "Palavra-chave encontrada" : "Palavra-chave não encontrada");
        return { kind: "next", handle: ok ? "match" : "no_match" };
      }

      case "router": {
        const cfg = node.config as RouterConfig;
        const i = matchRoute(ex.context.lastText, cfg);
        await log("ok", i >= 0 ? `Grupo ${i + 1} (${cfg.routes[i].keywords.filter((k) => k.trim()).join(", ")})` : "Nenhum grupo de palavras encontrado");
        return { kind: "next", handle: i >= 0 ? `route_${i}` : "no_match" };
      }

      case "comment": {
        if (!ex.context.commentId) {
          await log("skipped", "Sem comentário para responder");
          return { kind: "next", handle: "next" };
        }
        const replies = (node.config as CommentConfig).replies.filter((r) => r.trim());
        const contact = await this.repo.contact(ex.contactId);
        const text = renderText(replies[Math.floor(this.random() * replies.length)] ?? "", { username: contact?.username ?? null });
        const cred = await this.credentials(ex.accountId);
        if (!cred) return this.fail(ex, log, "Conta sem token cadastrado.");
        const pausedUntil = this.rateLimitedUntil(ex.accountId, cred.rateLimitedUntil);
        if (pausedUntil) return this.retryLater(ex, log, pausedUntil);
        try {
          await this.messenger.replyToComment(ex.context.commentId, cred.token, text);
          await this.onCallSucceeded(ex.accountId, cred.rateLimitedUntil);
          await log("ok", `Resposta pública: "${text}"`);
        } catch (err) {
          // Limite da Meta: nada foi publicado; tenta este bloco de novo depois.
          if (err instanceof GraphError && err.isRateLimit) return this.retryLater(ex, log, await this.onRateLimit(ex.accountId, err));
          // Outra falha na resposta pública não impede a resposta privada.
          await log("failed", `Resposta pública não enviada: ${explainSendError(err)}`);
          if (err instanceof GraphError && err.isAuthError) await this.repo.markAccountError(ex.accountId, err.message);
        }
        return { kind: "next", handle: "next" };
      }

      case "message": {
        const cfg = node.config as MessageConfig;
        const r = await this.send(ex, cfg.text, undefined, log, cfg.button?.url ? cfg.button : undefined);
        return r ?? { kind: "next", handle: "next" };
      }

      case "question": {
        const cfg = node.config as QuestionConfig;
        const r = await this.send(ex, cfg.text, undefined, log);
        if (r) return r;
        await log("waiting", `Aguardando resposta (até ${cfg.timeoutHours} h)`);
        return { kind: "wait", waitingFor: "reply", hours: cfg.timeoutHours, resumeNode: node.key };
      }

      case "button": {
        const cfg = node.config as ButtonConfig;
        const qr = cfg.options.map((title, i) => ({ title, payload: String(i) }));
        const r = await this.send(ex, cfg.text, qr, log);
        if (r) return r;
        await log("waiting", `Aguardando toque num botão (até ${cfg.timeoutHours} h)`);
        return { kind: "wait", waitingFor: "reply", hours: cfg.timeoutHours, resumeNode: node.key };
      }

      case "condition": {
        const cfg = node.config as ConditionConfig;
        const c = await this.repo.contact(ex.contactId);
        const v = normalize(cfg.value);
        const ok =
          cfg.rule === "has_tag" ? !!c?.tags.some((t) => normalize(t) === v)
          : cfg.rule === "status_is" ? c?.status === cfg.value
          : cfg.rule === "source_is" ? c?.source === cfg.value
          : normalize(ex.context.lastText).includes(v);
        await log("ok", `Condição: ${ok ? "sim" : "não"}`);
        return { kind: "next", handle: ok ? "true" : "false" };
      }

      case "wait": {
        const cfg = node.config as WaitConfig;
        await log("waiting", `Aguardando ${cfg.amount} ${cfg.unit === "minutes" ? "min" : "h"}`);
        return { kind: "wait", waitingFor: "timer", hours: waitHours(cfg), resumeNode: this.target(graph, node.key, "next") };
      }

      case "ai":
        // A IA entra na Fase 7. Até lá, o fluxo segue pela saída "Precisa de humano".
        await log("skipped", "IA ainda não disponível (Fase 7): seguindo como “precisa de humano”.");
        return { kind: "next", handle: "handoff" };

      case "tag": {
        const cfg = node.config as TagConfig;
        await this.repo.setTag(ex.workspaceId, ex.contactId, cfg.tag.trim().toLowerCase(), cfg.action === "add");
        await log("ok", `Etiqueta "${cfg.tag}" ${cfg.action === "add" ? "adicionada" : "removida"}`);
        return { kind: "next", handle: "next" };
      }

      case "handoff": {
        const convId = await this.repo.ensureConversation(ex.workspaceId, ex.accountId, ex.contactId);
        await this.repo.handoff(convId, (node.config as HandoffConfig).note ?? "");
        await log("ok", "Conversa transferida para a equipe");
        return { kind: "end", status: "completed" };
      }

      case "end":
        return { kind: "end", status: "completed" };
    }
  }

  /** Envia uma mensagem. Devolve um Outcome só em caso de falha. */
  private async send(
    ex: Execution,
    text: string,
    quickReplies: { title: string; payload: string }[] | undefined,
    log: (s: "ok" | "skipped" | "failed" | "waiting", d: string) => Promise<void>,
    button?: LinkButton,
  ): Promise<Outcome | null> {
    const contact = await this.repo.contact(ex.contactId);
    if (!contact) return this.fail(ex, log, "Contato não encontrado.");
    text = renderText(text, { username: contact.username });
    // Botão de link: troca o destino por um link rastreado (conta o clique). Se não
    // der para rastrear, manda o link original — nunca deixa o contato sem o link.
    let sendButton = button;
    let linkCode: string | null = null;
    if (button && this.linkBase && this.newLinkCode && ex.id) {
      const slot = ex.currentNodeKey ?? "_";
      linkCode = ex.context.trackedLinks?.[slot] ?? null;
      if (!linkCode) {
        const code = this.newLinkCode();
        const ok = await this.repo.createTrackedLink({
          code,
          workspaceId: ex.workspaceId,
          automationId: ex.automationId,
          executionId: ex.id,
          contactId: ex.contactId,
          mediaId: ex.context.mediaId,
          nodeKey: ex.currentNodeKey,
          targetUrl: button.url,
        });
        if (ok) {
          linkCode = code;
          ex.context = { ...ex.context, trackedLinks: { ...ex.context.trackedLinks, [slot]: code } };
        }
      }
      if (linkCode) sendButton = { ...button, url: `${this.linkBase}/l/${linkCode}` };
    }
    const conv = await this.repo.conversation(ex.accountId, ex.contactId);
    if (this.teamHoldUntil(conv)) {
      await log("skipped", "Conversa com a equipe: envio cancelado.");
      return { kind: "end", status: "skipped", error: "A conversa passou para a equipe." };
    }
    const cred = await this.credentials(ex.accountId);
    if (!cred) return this.fail(ex, log, "Conta sem token cadastrado.");
    // Meta pediu para esperar: nem tenta (insistir prolonga o bloqueio).
    const pausedUntil = this.rateLimitedUntil(ex.accountId, cred.rateLimitedUntil);
    if (pausedUntil) return this.retryLater(ex, log, pausedUntil);

    let recipient: Recipient;
    let how: string;
    if (ex.context.event === "comment" && !ex.context.privateReplyUsed && ex.context.commentId) {
      if (!(await this.repo.claimPrivateReply(ex.workspaceId, ex.context.commentId, ex.id))) {
        return this.fail(ex, log, "Este comentário já recebeu uma resposta privada (a Meta permite só uma).");
      }
      recipient = { comment_id: ex.context.commentId };
      how = "Resposta privada";
    } else {
      const last = conv?.lastInboundAt ? new Date(conv.lastInboundAt).getTime() : null;
      if (!last || this.now().getTime() - last >= WINDOW_MS) {
        return this.fail(ex, log, "Fora da janela de 24 h: o contato precisa escrever antes de receber outra mensagem.");
      }
      recipient = { id: contact.igScopedId };
      how = "Mensagem";
    }

    let messageId: string | null;
    let fellBack = false;
    try {
      ({ messageId, fellBack = false } = await this.messenger.send(cred.igUserId, cred.token, recipient, text, quickReplies, sendButton));
    } catch (err) {
      if (err instanceof GraphError && err.isAuthError) await this.repo.markAccountError(ex.accountId, err.message);
      if (err instanceof GraphError && err.isRateLimit) {
        if ("comment_id" in recipient) await this.repo.releasePrivateReply(recipient.comment_id);
        return this.retryLater(ex, log, await this.onRateLimit(ex.accountId, err));
      }
      // Recusa da Meta ou falha de conexão: nada saiu, a resposta privada continua disponível.
      // Tempo esgotado: pode ter saído, então a reserva fica (evita mandar duas vezes).
      const surelyNotSent = err instanceof GraphError || (err instanceof TypeError && /fetch failed/i.test(err.message));
      if ("comment_id" in recipient && surelyNotSent) await this.repo.releasePrivateReply(recipient.comment_id);
      return this.fail(ex, log, explainSendError(err));
    }
    await this.onCallSucceeded(ex.accountId, cred.rateLimitedUntil);
    if (linkCode) await this.repo.markLinkSent(linkCode);
    ex.context = { ...ex.context, privateReplyUsed: true };
    const convId = await this.repo.ensureConversation(ex.workspaceId, ex.accountId, ex.contactId);
    await this.repo.recordAutomationMessage({ workspaceId: ex.workspaceId, conversationId: convId, igMessageId: messageId, text, senderType: "automation" });
    const extra = quickReplies
      ? ` [${quickReplies.map((q) => q.title).join("] [")}]`
      : button
        ? fellBack
          ? ` (a Meta recusou o botão; o link foi como texto: ${button.url})`
          : ` [botão "${button.title}" → ${button.url}]${linkCode ? " · clique rastreado" : ""}`
        : "";
    await log("ok", `${how}: "${text.slice(0, 120)}"${extra}`);
    return null;
  }

  // ---------------------------------------------------------------- limite da Meta
  /** Pausa vigente da conta (desta rodada ou gravada no banco), ou null. */
  private rateLimitedUntil(accountId: string, stored: string | null): Date | null {
    const candidates = [this.limited.get(accountId), stored ? new Date(stored) : undefined].filter((d): d is Date => !!d);
    const until = candidates.sort((a, b) => b.getTime() - a.getTime())[0];
    return until && until > this.now() ? until : null;
  }

  /** Registra o bloqueio (pausa crescente no banco) e devolve até quando a conta fica pausada. */
  private async onRateLimit(accountId: string, err: GraphError): Promise<Date> {
    const stored = await this.repo.markRateLimited(accountId, err.usage?.regainMinutes ?? 0, err.message);
    const until = stored ? new Date(stored) : new Date(this.now().getTime() + err.retryAfterMinutes * 60_000);
    this.limited.set(accountId, until);
    this.cleared.delete(accountId);
    return until;
  }

  /** Chamada aceita depois de um bloqueio: zera a sequência de pausas (uma vez por rodada). */
  private async onCallSucceeded(accountId: string, stored: string | null) {
    if ((stored || this.limited.has(accountId)) && !this.cleared.has(accountId)) {
      this.cleared.add(accountId);
      this.limited.delete(accountId);
      await this.repo.clearRateLimit(accountId);
    }
  }

  /**
   * Reagenda o mesmo bloco para depois da pausa. Num pico de comentários a fila
   * anda aos poucos, na ordem de chegada; desiste só depois de RATE_LIMIT_GIVE_UP_MS
   * desde o primeiro bloqueio (a resposta privada vale por 7 dias).
   */
  private async retryLater(ex: Execution, log: (s: "failed" | "waiting", d: string) => Promise<void>, until: Date): Promise<Outcome> {
    const since = ex.context.rateLimitedSince ?? this.now().toISOString();
    if (this.now().getTime() - new Date(since).getTime() > RATE_LIMIT_GIVE_UP_MS) {
      const message = "Limite de chamadas da Meta: desistiu depois de 24 h tentando.";
      await log("failed", message);
      return { kind: "end", status: "failed", error: message, rateLimited: true };
    }
    const tries = (ex.context.rateLimitRetries ?? 0) + 1;
    ex.context = { ...ex.context, rateLimitRetries: tries, rateLimitedSince: since };
    const at = new Date(until.getTime() + 60_000);
    await log("waiting", `Limite de chamadas da Meta: na fila, nova tentativa às ${at.toISOString().slice(11, 16)} (UTC) · tentativa ${tries}.`);
    return { kind: "wait", waitingFor: "timer", hours: (at.getTime() - this.now().getTime()) / 3600_000, resumeNode: ex.currentNodeKey };
  }

  // ---------------------------------------------------------------- utilitários
  private async fail(ex: Execution, log: (s: "failed", d: string) => Promise<void>, message: string): Promise<Outcome> {
    await log("failed", message);
    return { kind: "end", status: "failed", error: message };
  }

  private async finish(ex: Execution, status: "completed" | "failed" | "skipped", error?: string) {
    await this.repo.saveExecution(ex.id, {
      status, finished: true, error: error ?? null, waitingFor: null, resumeAt: null,
      currentNodeKey: ex.currentNodeKey, context: ex.context, stepCount: ex.stepCount,
    });
    this.summary[status === "completed" ? "completed" : status === "failed" ? "failed" : "skipped"]++;
  }

  private async circuitBreaker(automationId: string) {
    const since = new Date(this.now().getTime() - FAILURE_WINDOW_MS).toISOString();
    if ((await this.repo.recentFailures(automationId, since)) >= FAILURE_LIMIT) {
      await this.repo.pauseAutomation(automationId, `Pausada automaticamente: ${FAILURE_LIMIT} falhas em 10 minutos.`);
    }
  }

  private target(graph: FlowGraph, key: string, handle: string): string | null {
    return graph.edges.find((e) => e.source === key && (e.handle ?? "next") === handle)?.target ?? null;
  }

  private async graph(automationId: string, version: number) {
    const k = `${automationId}:${version}`;
    if (!this.graphs.has(k)) this.graphs.set(k, await this.repo.versionGraph(automationId, version));
    return this.graphs.get(k)!;
  }

  private async credentials(accountId: string) {
    if (!this.creds.has(accountId)) this.creds.set(accountId, await this.repo.accountCredentials(accountId));
    return this.creds.get(accountId)!;
  }
}
