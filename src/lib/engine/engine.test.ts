import { beforeEach, describe, expect, it } from "vitest";
import { Engine } from "./engine";
import { templateGraph } from "@/lib/automation/templates";
import { GraphError } from "@/lib/meta/graph";
import type { FlowGraph } from "@/lib/automation/types";
import type { ActiveAutomation, ConversationState, DispatchEvent, Execution, ExecutionPatch, Messenger, Recipient, Repo, StepLog } from "./types";

// ---------------------------------------------------------------- banco em memória
class MemRepo implements Repo {
  events: DispatchEvent[] = [];
  automations: (ActiveAutomation & { active: boolean; graph: FlowGraph })[] = [];
  executions: (Execution & { status: string; error: string | null; resumeAt: string | null; triggerEventId: string; startedAt: string })[] = [];
  steps: StepLog[] = [];
  contacts = new Map<string, { id: string; igScopedId: string; username: string | null; status: string; source: string; tags: string[]; fields: Record<string, string> }>();
  conversations = new Map<string, ConversationState>(); // contactId → conversa
  messages: { text: string; senderType: string; igMessageId: string | null }[] = [];
  privateReplies = new Set<string>();
  accountErrors: string[] = [];
  paused: string[] = [];
  now = () => new Date("2026-11-20T12:00:00Z");

  async claimEventsForDispatch() { const e = this.events; this.events = []; return e; }
  async claimDueExecutions() {
    const due = this.executions
      .filter((x) => x.status === "waiting" && x.resumeAt && x.resumeAt <= this.now().toISOString())
      .sort((a, b) => (a.resumeAt! < b.resumeAt! ? -1 : a.resumeAt! > b.resumeAt! ? 1 : a.startedAt.localeCompare(b.startedAt)));
    due.forEach((x) => (x.status = "running"));
    return due.map((x) => ({ ...x }));
  }
  async claimWaitingReply(contactId: string) {
    const x = this.executions.find((e) => e.contactId === contactId && e.status === "waiting" && e.waitingFor === "reply");
    if (!x) return null;
    x.status = "running";
    return { ...x };
  }
  async accountByIgId(ws: string, ig: string) { return ig === "IG" ? { id: "ACC", workspaceId: ws, igUserId: "IG" } : null; }
  async activeAutomations(_ws: string, type: "comment" | "direct") { return this.automations.filter((a) => a.active && a.triggerType === type); }
  async automationIsActive(id: string) { return !!this.automations.find((a) => a.id === id)?.active; }
  async versionGraph(id: string) { return this.automations.find((a) => a.id === id)?.graph ?? null; }
  async hasRecentExecution(automationId: string, contactId: string, since: string, mediaId: string | null) {
    return this.executions.some((x) => x.automationId === automationId && x.contactId === contactId && x.startedAt >= since && x.status !== "skipped" && (mediaId === null || x.context.mediaId === mediaId));
  }
  async createExecution(input: Parameters<Repo["createExecution"]>[0]) {
    if (this.executions.some((x) => x.automationId === input.automationId && x.triggerEventId === input.triggerEventId)) return null;
    const ex = { ...input, id: `EX${this.executions.length + 1}`, stepCount: 0, waitingFor: null, status: "running", error: null, resumeAt: null, startedAt: this.now().toISOString() };
    this.executions.push(ex);
    return { ...ex };
  }
  async createSkippedExecution(i: Parameters<Repo["createSkippedExecution"]>[0]) {
    this.executions.push({ ...i, id: `EX${this.executions.length + 1}`, stepCount: 0, waitingFor: null, currentNodeKey: null, status: "skipped", error: i.reason, resumeAt: null, startedAt: this.now().toISOString(), context: {} as never });
  }
  async saveExecution(id: string, p: ExecutionPatch) {
    const x = this.executions.find((e) => e.id === id)!;
    if (p.status) x.status = p.status;
    if (p.currentNodeKey !== undefined) x.currentNodeKey = p.currentNodeKey;
    if (p.context) x.context = p.context;
    if (p.waitingFor !== undefined) x.waitingFor = p.waitingFor;
    if (p.resumeAt !== undefined) x.resumeAt = p.resumeAt;
    if (p.error !== undefined) x.error = p.error;
    if (p.stepCount !== undefined) x.stepCount = p.stepCount;
  }
  async logStep(_ws: string, _ex: string, s: StepLog) { this.steps.push(s); }
  async contact(id: string) { return this.contacts.get(id) ?? null; }
  async conversation(_acc: string, contactId: string) { return this.conversations.get(contactId) ?? null; }
  async ensureConversation(_ws: string, _acc: string, contactId: string) {
    if (!this.conversations.has(contactId)) this.conversations.set(contactId, { id: `CONV-${contactId}`, handler: "automation", automationPaused: false, lastInboundAt: null, lastTeamActivityAt: null });
    return this.conversations.get(contactId)!.id;
  }
  async recordAutomationMessage(i: { text: string; senderType: string; igMessageId: string | null }) { this.messages.push(i); }
  async claimPrivateReply(_ws: string, commentId: string) { if (this.privateReplies.has(commentId)) return false; this.privateReplies.add(commentId); return true; }
  async releasePrivateReply(commentId: string) { this.privateReplies.delete(commentId); }
  async setTag(_ws: string, contactId: string, tag: string, add: boolean) {
    const c = this.contacts.get(contactId)!;
    c.tags = add ? [...new Set([...c.tags, tag])] : c.tags.filter((t) => t !== tag);
  }
  async setContactField(contactId: string, k: string, v: string) { this.contacts.get(contactId)!.fields[k] = v; }
  async handoff(convId: string | null) {
    for (const c of this.conversations.values()) if (c.id === convId) { c.handler = "human"; c.automationPaused = true; c.lastTeamActivityAt = this.now().toISOString(); }
  }
  async returnToAutomation(convId: string) {
    for (const c of this.conversations.values()) if (c.id === convId) { c.handler = "automation"; c.automationPaused = false; }
  }
  rateLimitedUntil: string | null = null;
  rateLimitMarks: string[] = [];
  streak = 0;
  async accountCredentials() { return { token: "TOKEN", igUserId: "IG", rateLimitedUntil: this.rateLimitedUntil }; }
  // Mesma regra do banco (mark_rate_limited): 15, 30, 60, 120 min.
  async markRateLimited(_a: string, min: number) {
    const minutes = Math.max(min, Math.min(120, 15 * 2 ** Math.min(this.streak, 3)));
    this.streak++;
    const until = new Date(this.now().getTime() + minutes * 60_000).toISOString();
    this.rateLimitMarks.push(until);
    this.rateLimitedUntil = until;
    return until;
  }
  async clearRateLimit() { this.streak = 0; this.rateLimitedUntil = null; }
  links: { code: string; mediaId: string | null; targetUrl: string; contactId: string; sent: boolean }[] = [];
  failLinks = false;
  async createTrackedLink(l: { code: string; mediaId: string | null; targetUrl: string; contactId: string }) {
    if (this.failLinks) return false;
    this.links.push({ ...l, sent: false });
    return true;
  }
  async markLinkSent(code: string) { const l = this.links.find((x) => x.code === code); if (l) l.sent = true; }
  async markAccountError(_a: string, m: string) { this.accountErrors.push(m); }
  async recentFailures(id: string) { return this.executions.filter((x) => x.automationId === id && x.status === "failed").length; }
  async pauseAutomation(id: string) { this.paused.push(id); this.automations.find((a) => a.id === id)!.active = false; }
}

class FakeMessenger implements Messenger {
  sent: { recipient: Recipient; text: string; quickReplies?: unknown; button?: unknown }[] = [];
  publicReplies: { commentId: string; text: string }[] = [];
  failWith: Error | null = null;
  async send(_acc: string, _t: string, recipient: Recipient, text: string, quickReplies?: { title: string; payload: string }[], button?: { title: string; url: string }) {
    if (this.failWith) throw this.failWith;
    this.sent.push({ recipient, text, quickReplies, ...(button ? { button } : {}) });
    return { messageId: `mid-${this.sent.length}` };
  }
  async replyToComment(commentId: string, _t: string, text: string) { this.publicReplies.push({ commentId, text }); }
}

// ---------------------------------------------------------------- cenário
const LINK = "https://exemplo.com/material";
function linkGraph(): FlowGraph {
  const g = templateGraph("comment_link").graph;
  (g.nodes.find((n) => n.key === "link")!.config as { button: { url: string } }).button.url = LINK;
  return g;
}
const comment = (id: string, text: string, contactId = "C1", mediaId = "M1"): DispatchEvent => ({
  id, workspaceId: "WS", accountIgId: "IG", contactId, kind: "comentario", isEcho: false, text, commentId: `COMMENT-${id}`, mediaId, quickReplyPayload: null, occurredAt: "2026-11-20T12:00:00Z",
});
const dm = (id: string, text: string, contactId = "C1", payload: string | null = null): DispatchEvent => ({
  id, workspaceId: "WS", accountIgId: "IG", contactId, kind: "mensagem", isEcho: false, text, commentId: null, mediaId: null, quickReplyPayload: payload, occurredAt: "2026-11-20T12:00:00Z",
});

let repo: MemRepo;
let msgr: FakeMessenger;
const engine = () => new Engine({ repo, messenger: msgr, now: repo.now, random: () => 0 });

function addAutomation(graph: FlowGraph, opts: Partial<ActiveAutomation> = {}) {
  const trig = graph.nodes.find((n) => n.type === "trigger")!.config as { event: "comment" | "direct" };
  repo.automations.push({
    id: `A${repo.automations.length + 1}`, workspaceId: "WS", name: "x", accountId: null, triggerType: trig.event,
    triggerConfig: { event: trig.event, accountId: null, mediaIds: [] }, publishedVersion: 1,
    testMode: false, testUsernames: [], active: true, graph, ...opts,
  });
}

beforeEach(() => {
  repo = new MemRepo();
  msgr = new FakeMessenger();
  repo.contacts.set("C1", { id: "C1", igScopedId: "SEG-1", username: "seguidora", status: "new", source: "comment", tags: [], fields: {} });
  repo.contacts.set("C2", { id: "C2", igScopedId: "SEG-2", username: "outra", status: "new", source: "comment", tags: [], fields: {} });
});

describe("modelo QUERO → link", () => {
  it("responde em público, manda o link como resposta privada e etiqueta", async () => {
    addAutomation(linkGraph());
    repo.events = [comment("e1", "Quero!")];
    const s = await engine().run();
    // {usuario} vira o @ do contato; o link vai no botão.
    expect(msgr.publicReplies).toEqual([{ commentId: "COMMENT-e1", text: "@seguidora te mandei no Direct! 📩" }]);
    expect(msgr.sent).toEqual([
      {
        recipient: { comment_id: "COMMENT-e1" },
        text: "Oi @seguidora! Aqui está o material que você pediu 👇",
        quickReplies: undefined,
        button: { title: "Acessar", url: LINK },
      },
    ]);
    expect(repo.contacts.get("C1")!.tags).toEqual(["lead"]);
    expect(repo.messages[0]).toMatchObject({ senderType: "automation", igMessageId: "mid-1" });
    expect(repo.executions[0].status).toBe("completed");
    expect(s).toMatchObject({ started: 1, completed: 1, failed: 0 });
  });

  it("comentário sem a palavra-chave não cria execução nem envia nada", async () => {
    addAutomation(linkGraph());
    repo.events = [comment("e1", "que lindo")];
    await engine().run();
    expect(repo.executions).toHaveLength(0);
    expect(msgr.sent).toHaveLength(0);
  });

  it("mesmo evento duas vezes: uma execução só", async () => {
    addAutomation(linkGraph());
    repo.events = [comment("e1", "quero"), comment("e1", "quero")];
    await engine().run();
    expect(repo.executions).toHaveLength(1);
    expect(msgr.sent).toHaveLength(1);
  });

  it("mesma pessoa comentando de novo no mesmo post em 24 h não recebe de novo; em outro post recebe", async () => {
    addAutomation(linkGraph());
    repo.events = [comment("e1", "quero"), comment("e2", "quero de novo"), comment("e3", "quero", "C1", "M2")];
    await engine().run();
    expect(msgr.sent.map((s) => s.recipient)).toEqual([{ comment_id: "COMMENT-e1" }, { comment_id: "COMMENT-e3" }]);
  });

  it("modo de teste: só responde a quem está na lista", async () => {
    addAutomation(linkGraph(), { testMode: true, testUsernames: ["@Seguidora"] });
    repo.events = [comment("e1", "quero", "C1"), comment("e2", "quero", "C2")];
    await engine().run();
    expect(msgr.sent).toHaveLength(1);
    expect(repo.executions.find((x) => x.contactId === "C2")).toMatchObject({ status: "skipped", error: expect.stringMatching(/Modo de teste: @outra/) });
  });

  it("conversa com a equipe (menos de 24 h): não dispara e registra o motivo", async () => {
    addAutomation(linkGraph());
    repo.conversations.set("C1", { id: "CV", handler: "human", automationPaused: true, lastInboundAt: null, lastTeamActivityAt: "2026-11-20T02:00:00Z" });
    repo.events = [comment("e1", "quero")];
    await engine().run();
    expect(msgr.sent).toHaveLength(0);
    expect(msgr.publicReplies).toHaveLength(0);
    expect(repo.executions[0]).toMatchObject({ status: "skipped", error: expect.stringMatching(/Conversa com a equipe.*2026-11-21 02:00/) });
  });

  it("conversa com a equipe há mais de 24 h: volta para a automação e responde", async () => {
    addAutomation(linkGraph());
    repo.conversations.set("C1", { id: "CV", handler: "human", automationPaused: true, lastInboundAt: null, lastTeamActivityAt: "2026-11-19T11:00:00Z" });
    repo.events = [comment("e1", "quero")];
    await engine().run();
    expect(msgr.sent).toHaveLength(1);
    expect(repo.conversations.get("C1")).toMatchObject({ handler: "automation", automationPaused: false });
  });

  it("comentário sem a palavra-chave não registra 'conversa com a equipe'", async () => {
    addAutomation(linkGraph());
    repo.conversations.set("C1", { id: "CV", handler: "human", automationPaused: true, lastInboundAt: null, lastTeamActivityAt: "2026-11-20T11:00:00Z" });
    repo.events = [comment("e1", "que lindo")];
    await engine().run();
    expect(repo.executions).toHaveLength(0);
  });

  it("uma resposta privada por comentário, mesmo com duas automações", async () => {
    addAutomation(linkGraph());
    addAutomation(linkGraph());
    repo.events = [comment("e1", "quero")];
    await engine().run();
    expect(msgr.sent).toHaveLength(1);
    expect(repo.executions).toHaveLength(1); // uma automação por evento
  });
});

describe("links rastreados", () => {
  let seq = 0;
  const tracked = () =>
    new Engine({ repo, messenger: msgr, now: repo.now, random: () => 0, linkBase: "https://app.test", newLinkCode: () => `CODE${String(++seq).padStart(6, "0")}` });

  it("o botão leva ao link rastreado, com publicação e contato; marcado como enviado", async () => {
    addAutomation(linkGraph());
    repo.events = [comment("e1", "quero", "C1", "M7")];
    await tracked().run();
    const sentUrl = (msgr.sent[0].button as { url: string }).url;
    expect(sentUrl).toMatch(/^https:\/\/app\.test\/l\/CODE\d{6}$/);
    expect(repo.links).toEqual([expect.objectContaining({ mediaId: "M7", targetUrl: LINK, contactId: "C1", sent: true })]);
  });

  it("sem endereço público ou se o registro falhar, manda o link original", async () => {
    addAutomation(linkGraph());
    repo.events = [comment("e1", "quero")];
    await engine().run();
    expect((msgr.sent[0].button as { url: string }).url).toBe(LINK);
    repo.failLinks = true;
    repo.events = [comment("e2", "quero", "C2", "M2")];
    await tracked().run();
    expect((msgr.sent[1].button as { url: string }).url).toBe(LINK);
  });

  it("envio repetido por limite da Meta reaproveita o mesmo link (não infla o relatório)", async () => {
    addAutomation(linkGraph());
    msgr.failWith = new GraphError("limit", 400, 4);
    repo.events = [comment("e1", "quero")];
    await tracked().run();
    msgr.failWith = null;
    repo.now = () => new Date(new Date(repo.rateLimitedUntil!).getTime() + 61_000);
    await tracked().run();
    expect(repo.links).toHaveLength(1);
    expect(repo.links[0].sent).toBe(true);
    expect((msgr.sent[0].button as { url: string }).url).toContain(repo.links[0].code);
  });
});

describe("várias palavras-chave", () => {
  const n = (key: string, type: string, config: unknown) => ({ key, type, config, x: 0, y: 0 }) as FlowGraph["nodes"][number];
  const e = (source: string, target: string, handle = "next") => ({ source, target, handle });
  const routerGraph = (): FlowGraph => ({
    nodes: [
      n("t", "trigger", { event: "comment", accountId: null, mediaIds: [] }),
      n("r", "router", { match: "contains", routes: [{ keywords: ["quero"] }, { keywords: ["preço", "valor"] }] }),
      n("a", "message", { text: "Ebook {usuario}", button: { title: "Baixar", url: "https://a.com" } }),
      n("b", "message", { text: "Tabela: https://b.com" }),
      n("fim", "end", {}),
    ],
    edges: [e("t", "r"), e("r", "a", "route_0"), e("r", "b", "route_1"), e("r", "fim", "no_match")],
  });

  it("cada palavra leva ao seu material; comentário sem nenhuma não cria execução", async () => {
    addAutomation(routerGraph());
    repo.events = [comment("e1", "qual o valor?"), comment("e2", "QUERO", "C2"), comment("e3", "que lindo", "C1", "M9")];
    await engine().run();
    expect(msgr.sent.map((m) => m.text)).toEqual(["Tabela: https://b.com", "Ebook @outra"]);
    expect(msgr.sent[1].button).toEqual({ title: "Baixar", url: "https://a.com" });
    expect(repo.executions).toHaveLength(2);
  });
});

describe("falhas", () => {
  it("token inválido: marca a conta e falha a execução com mensagem clara", async () => {
    addAutomation(linkGraph());
    msgr.failWith = new GraphError("expired", 400, 190);
    repo.events = [comment("e1", "quero")];
    await engine().run();
    expect(repo.accountErrors).toHaveLength(1);
    expect(repo.executions[0]).toMatchObject({ status: "failed", error: expect.stringMatching(/token/i) });
  });

  it("Meta recusou ou sem conexão: a resposta privada do comentário fica livre; tempo esgotado: fica reservada", async () => {
    addAutomation(linkGraph());
    msgr.failWith = new TypeError("fetch failed");
    repo.events = [comment("e1", "quero")];
    await engine().run();
    expect(repo.privateReplies.has("COMMENT-e1")).toBe(false);

    msgr.failWith = Object.assign(new Error("The operation was aborted due to timeout"), { name: "TimeoutError" });
    repo.events = [comment("e2", "quero", "C2")];
    await engine().run();
    expect(repo.privateReplies.has("COMMENT-e2")).toBe(true);
  });

  it("limite da Meta: não falha nem pausa a automação; espera, não insiste e envia depois", async () => {
    addAutomation(linkGraph());
    let attempts = 0;
    const realSend = msgr.send.bind(msgr);
    msgr.send = async (...args: Parameters<FakeMessenger["send"]>) => {
      attempts++;
      if (msgr.failWith) throw msgr.failWith;
      return realSend(...args);
    };
    msgr.failWith = new GraphError("Application request limit reached", 400, 4);
    repo.events = Array.from({ length: 6 }, (_, i) => comment(`e${i}`, "quero", "C1", `M${i}`));
    await engine().run();
    expect(attempts).toBe(1); // depois do primeiro limite, ninguém mais chama a Meta nesta rodada
    expect(repo.paused).toEqual([]);
    expect(repo.rateLimitMarks).toHaveLength(1);
    expect(repo.executions.every((x) => x.status === "waiting" && x.waitingFor === "timer")).toBe(true);
    expect(repo.privateReplies.has("COMMENT-e0")).toBe(false); // resposta privada continua disponível

    // Ainda dentro da pausa: nada é chamado.
    repo.now = () => new Date("2026-11-20T12:10:00Z");
    await engine().run();
    expect(attempts).toBe(1);

    // Pausa vencida e Meta liberou: todos recebem.
    msgr.failWith = null;
    repo.now = () => new Date("2026-11-20T12:17:00Z");
    await engine().run();
    expect(msgr.sent).toHaveLength(6);
    expect(repo.executions.every((x) => x.status === "completed")).toBe(true);
  });

  it("pico com cota pequena: pausa crescente, fila na ordem de chegada e ninguém fica sem o link", async () => {
    addAutomation(linkGraph());
    // A Meta aceita só 2 envios por "janela"; depois bloqueia.
    let budget = 2;
    const realSend = msgr.send.bind(msgr);
    msgr.send = async (...args: Parameters<FakeMessenger["send"]>) => {
      if (budget <= 0) throw new GraphError("Application request limit reached", 400, 4);
      budget--;
      return realSend(...args);
    };
    for (let i = 0; i < 8; i++) repo.contacts.set(`P${i}`, { id: `P${i}`, igScopedId: `S${i}`, username: `p${i}`, status: "new", source: "comment", tags: [], fields: {} });
    repo.events = Array.from({ length: 8 }, (_, i) => comment(`e${i}`, "quero", `P${i}`));
    let t = new Date("2026-11-20T12:00:00Z").getTime();
    repo.now = () => new Date(t);
    await engine().run();
    expect(msgr.sent.map((m) => (m.recipient as { comment_id: string }).comment_id)).toEqual(["COMMENT-e0", "COMMENT-e1"]);
    expect(repo.paused).toEqual([]);

    // A cada pausa vencida a Meta libera mais 2: a fila anda na ordem dos comentários.
    for (let round = 0; round < 6 && msgr.sent.length < 8; round++) {
      t = new Date(repo.rateLimitedUntil!).getTime() + 61_000;
      budget = 2;
      await engine().run();
    }
    expect(msgr.sent.map((m) => (m.recipient as { comment_id: string }).comment_id)).toEqual(
      Array.from({ length: 8 }, (_, i) => `COMMENT-e${i}`),
    );
    expect(repo.executions.every((x) => x.status === "completed")).toBe(true);
    // Envio aceito depois do bloqueio zera a sequência de pausas.
    expect(repo.streak).toBe(0);
  });

  it("bloqueios seguidos dobram a pausa da conta (15, 30, 60 min)", async () => {
    addAutomation(linkGraph());
    msgr.failWith = new GraphError("limit", 400, 4);
    repo.events = [comment("e1", "quero")];
    let t = new Date("2026-11-20T12:00:00Z").getTime();
    const pauses: number[] = [];
    for (let i = 0; i < 3; i++) {
      repo.now = () => new Date(t);
      await engine().run();
      pauses.push((new Date(repo.rateLimitedUntil!).getTime() - t) / 60_000);
      t = new Date(repo.rateLimitedUntil!).getTime() + 61_000;
    }
    expect(pauses).toEqual([15, 30, 60]);
  });

  it("limite da Meta por mais de 24 h: desiste, sem pausar a automação", async () => {
    addAutomation(linkGraph());
    msgr.failWith = new GraphError("limit", 400, 613);
    repo.events = [comment("e1", "quero")];
    let t = new Date("2026-11-20T12:00:00Z").getTime();
    for (let i = 0; i < 20 && repo.executions[0]?.status !== "failed"; i++) {
      repo.now = () => new Date(t);
      await engine().run();
      t = new Date(repo.rateLimitedUntil!).getTime() + 61_000;
    }
    expect(repo.executions[0]).toMatchObject({ status: "failed", error: expect.stringMatching(/24 h/) });
    expect(repo.paused).toEqual([]);
  });

  it("falhas seguidas pausam a automação", async () => {
    addAutomation(linkGraph());
    msgr.failWith = new GraphError("boom", 500, 1);
    repo.events = Array.from({ length: 6 }, (_, i) => comment(`e${i}`, "quero", "C1", `M${i}`));
    await engine().run();
    expect(repo.paused).toEqual(["A1"]);
    expect(msgr.sent).toHaveLength(0);
  });
});

describe("Direct, botões, perguntas e esperas", () => {
  const n = (key: string, type: string, config: unknown) => ({ key, type, config, x: 0, y: 0 }) as FlowGraph["nodes"][number];
  const e = (source: string, target: string, handle = "next") => ({ source, target, handle });

  function buttonFlow(): FlowGraph {
    return {
      nodes: [
        n("t", "trigger", { event: "direct", accountId: null, mediaIds: [] }),
        n("b", "button", { text: "Quer o material?", options: ["Sim", "Não"], timeoutHours: 2 }),
        n("m", "message", { text: "Aqui está!" }),
        n("q", "question", { text: "Qual seu e-mail?", saveAs: "email", timeoutHours: 1 }),
        n("ok", "end", {}),
        n("h", "handoff", { note: "" }),
      ],
      edges: [e("t", "b"), e("b", "m", "option_0"), e("b", "h", "no_reply"), e("m", "q"), e("q", "ok", "answered")],
    };
  }

  it("botão: espera, retoma pelo payload, pergunta e guarda a resposta", async () => {
    addAutomation(buttonFlow());
    repo.conversations.set("C1", { id: "CV", handler: "automation", automationPaused: false, lastInboundAt: "2026-11-20T11:59:00Z", lastTeamActivityAt: null });
    repo.events = [dm("e1", "oi")];
    await engine().run();
    expect(msgr.sent[0]).toMatchObject({ recipient: { id: "SEG-1" }, text: "Quer o material?", quickReplies: [{ title: "Sim", payload: "0" }, { title: "Não", payload: "1" }] });
    expect(repo.executions[0]).toMatchObject({ status: "waiting", waitingFor: "reply" });

    repo.events = [dm("e2", "Sim", "C1", "0")];
    await engine().run();
    expect(msgr.sent.map((s) => s.text)).toEqual(["Quer o material?", "Aqui está!", "Qual seu e-mail?"]);
    expect(repo.executions).toHaveLength(1); // a resposta retomou, não iniciou outra automação

    repo.events = [dm("e3", "ana@exemplo.com")];
    await engine().run();
    expect(repo.contacts.get("C1")!.fields.email).toBe("ana@exemplo.com");
    expect(repo.executions[0].status).toBe("completed");
  });

  it("botão sem payload (veio pela consulta): reconhece pelo texto", async () => {
    addAutomation(buttonFlow());
    repo.conversations.set("C1", { id: "CV", handler: "automation", automationPaused: false, lastInboundAt: "2026-11-20T11:59:00Z", lastTeamActivityAt: null });
    repo.events = [dm("e1", "oi")];
    await engine().run();
    repo.events = [dm("e2", "sim")];
    await engine().run();
    expect(msgr.sent.map((s) => s.text)).toContain("Aqui está!");
  });

  it("sem resposta no prazo: segue pela saída 'Sem resposta' (transfere para a equipe)", async () => {
    addAutomation(buttonFlow());
    repo.conversations.set("C1", { id: "CV", handler: "automation", automationPaused: false, lastInboundAt: "2026-11-20T11:59:00Z", lastTeamActivityAt: null });
    repo.events = [dm("e1", "oi")];
    await engine().run();
    repo.now = () => new Date("2026-11-20T14:01:00Z"); // passou o prazo de 2 h
    await engine().run();
    expect(repo.executions[0].status).toBe("completed");
    expect(repo.conversations.get("C1")).toMatchObject({ handler: "human", automationPaused: true });
  });

  it("equipe assumiu enquanto esperava: a resposta do contato não aciona o robô", async () => {
    addAutomation(buttonFlow());
    repo.conversations.set("C1", { id: "CV", handler: "automation", automationPaused: false, lastInboundAt: "2026-11-20T11:59:00Z", lastTeamActivityAt: null });
    repo.events = [dm("e1", "oi")];
    await engine().run();
    repo.conversations.get("C1")!.handler = "human";
    repo.conversations.get("C1")!.lastTeamActivityAt = "2026-11-20T12:00:00Z";
    repo.events = [dm("e2", "Sim", "C1", "0")];
    await engine().run();
    expect(msgr.sent).toHaveLength(1);
    expect(repo.executions[0].status).toBe("skipped");
  });

  it("espera: pausa e continua quando vence; fora da janela de 24 h não envia", async () => {
    addAutomation({
      nodes: [n("t", "trigger", { event: "direct", accountId: null, mediaIds: [] }), n("w", "wait", { amount: 10, unit: "minutes" }), n("m", "message", { text: "Depois" })],
      edges: [e("t", "w"), e("w", "m")],
    });
    repo.conversations.set("C1", { id: "CV", handler: "automation", automationPaused: false, lastInboundAt: "2026-11-20T11:59:00Z", lastTeamActivityAt: null });
    repo.events = [dm("e1", "oi")];
    await engine().run();
    expect(msgr.sent).toHaveLength(0);
    expect(repo.executions[0]).toMatchObject({ status: "waiting", waitingFor: "timer", currentNodeKey: "m" });
    repo.now = () => new Date("2026-11-20T12:11:00Z");
    await engine().run();
    expect(msgr.sent.map((s) => s.text)).toEqual(["Depois"]);

    // Mesma automação, mas a janela fechou antes da espera vencer
    repo.executions = []; msgr.sent = [];
    repo.now = () => new Date("2026-11-20T12:00:00Z");
    repo.conversations.get("C1")!.lastInboundAt = "2026-11-19T12:05:00Z";
    repo.events = [dm("e9", "oi")];
    await engine().run();
    repo.now = () => new Date("2026-11-20T12:11:00Z");
    await engine().run();
    expect(msgr.sent).toHaveLength(0);
    expect(repo.executions[0]).toMatchObject({ status: "failed", error: expect.stringMatching(/24 h/) });
  });

  it("automação pausada durante a espera: execução é encerrada sem enviar", async () => {
    addAutomation({
      nodes: [n("t", "trigger", { event: "direct", accountId: null, mediaIds: [] }), n("w", "wait", { amount: 10, unit: "minutes" }), n("m", "message", { text: "Depois" })],
      edges: [e("t", "w"), e("w", "m")],
    });
    repo.conversations.set("C1", { id: "CV", handler: "automation", automationPaused: false, lastInboundAt: "2026-11-20T11:59:00Z", lastTeamActivityAt: null });
    repo.events = [dm("e1", "oi")];
    await engine().run();
    repo.automations[0].active = false;
    repo.now = () => new Date("2026-11-20T12:11:00Z");
    await engine().run();
    expect(msgr.sent).toHaveLength(0);
    expect(repo.executions[0].status).toBe("skipped");
  });

  it("Direct: a mesma pessoa não dispara a mesma automação de novo em 30 min", async () => {
    addAutomation({
      nodes: [n("t", "trigger", { event: "direct", accountId: null, mediaIds: [] }), n("m", "message", { text: "Olá!" })],
      edges: [e("t", "m")],
    });
    repo.conversations.set("C1", { id: "CV", handler: "automation", automationPaused: false, lastInboundAt: "2026-11-20T11:59:00Z", lastTeamActivityAt: null });
    repo.events = [dm("e1", "oi"), dm("e2", "tudo bem?")];
    await engine().run();
    expect(msgr.sent).toHaveLength(1);
  });

  it("IA (até a Fase 7) segue como 'precisa de humano'", async () => {
    addAutomation({
      nodes: [n("t", "trigger", { event: "direct", accountId: null, mediaIds: [] }), n("ai", "ai", { instructions: "" }), n("h", "handoff", { note: "" })],
      edges: [e("t", "ai"), e("ai", "h", "handoff")],
    });
    repo.conversations.set("C1", { id: "CV", handler: "automation", automationPaused: false, lastInboundAt: "2026-11-20T11:59:00Z", lastTeamActivityAt: null });
    repo.events = [dm("e1", "oi")];
    await engine().run();
    expect(msgr.sent).toHaveLength(0);
    expect(repo.conversations.get("C1")!.handler).toBe("human");
  });
});
