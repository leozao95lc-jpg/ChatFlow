import {
  handlesFor,
  LIMITS,
  NODE_META,
  PLACEHOLDER_LINK,
  type ButtonConfig,
  type CommentConfig,
  type ConditionConfig,
  type FlowGraph,
  type FlowNode,
  type KeywordConfig,
  type MessageConfig,
  type QuestionConfig,
  type RouterConfig,
  type TagConfig,
  type TriggerConfig,
  type WaitConfig,
} from "./types";
import { countVariables, unknownVariables, USERNAME_MAX } from "./variables";

export type Issue = { level: "error" | "warning"; message: string; nodeKey: string | null };

/**
 * Valida o fluxo antes de publicar: estrutura, configuração de cada bloco e as
 * regras de mensagens da Meta, percorrendo todos os caminhos possíveis.
 */
export function validateGraph(graph: FlowGraph): Issue[] {
  const issues: Issue[] = [];
  const add = (level: Issue["level"], message: string, nodeKey: string | null = null) => {
    if (!issues.some((i) => i.level === level && i.message === message && i.nodeKey === nodeKey)) {
      issues.push({ level, message, nodeKey });
    }
  };
  const byKey = new Map(graph.nodes.map((n) => [n.key, n]));

  if (graph.nodes.length > LIMITS.maxNodes) add("error", `Máximo de ${LIMITS.maxNodes} blocos por automação.`);

  // ---------- Estrutura ----------
  const triggers = graph.nodes.filter((n) => n.type === "trigger");
  if (triggers.length === 0) add("error", "Adicione um bloco de Gatilho: é ele que inicia o fluxo.");
  for (const extra of triggers.slice(1)) add("error", "Só pode haver um Gatilho por automação.", extra.key);

  const outgoing = new Map<string, Map<string, string>>(); // nó -> (saída -> destino)
  for (const e of graph.edges) {
    const src = byKey.get(e.source);
    const dst = byKey.get(e.target);
    if (!src || !dst) {
      add("error", "Há uma conexão com bloco inexistente. Salve de novo.");
      continue;
    }
    const handle = e.handle ?? "next";
    if (!handlesFor(src).some((h) => h.id === handle)) {
      add("error", "Conexão saindo de uma saída que não existe mais.", src.key);
      continue;
    }
    if (dst.type === "trigger") add("error", "O Gatilho não pode receber conexões: ele é sempre o início.", dst.key);
    const m = outgoing.get(src.key) ?? new Map<string, string>();
    if (m.has(handle)) add("error", "Cada saída pode ligar a um único bloco.", src.key);
    m.set(handle, dst.key);
    outgoing.set(src.key, m);
  }

  const trigger = triggers[0];
  if (trigger) {
    if (!outgoing.get(trigger.key)?.size) add("error", "Conecte o Gatilho ao primeiro passo do fluxo.", trigger.key);

    // Alcance e ciclos
    const reach = new Set<string>();
    const stack = [trigger.key];
    while (stack.length) {
      const k = stack.pop()!;
      if (reach.has(k)) continue;
      reach.add(k);
      for (const t of outgoing.get(k)?.values() ?? []) stack.push(t);
    }
    for (const n of graph.nodes) {
      if (!reach.has(n.key)) add("error", "Bloco solto: nenhum caminho a partir do Gatilho chega até ele.", n.key);
    }
    if (hasCycle(graph.nodes, outgoing)) {
      add("error", "O fluxo volta para um bloco anterior (laço). Laços podem enviar mensagens sem parar e não são permitidos.");
    }
  }

  // Saídas sem continuação
  for (const n of graph.nodes) {
    if (n.type === "trigger") continue;
    for (const h of handlesFor(n)) {
      if (!outgoing.get(n.key)?.has(h.id) && h.label) {
        add("warning", `Saída "${h.label}" sem continuação: nesse caso o fluxo termina.`, n.key);
      }
    }
  }

  // ---------- Configuração de cada bloco ----------
  const event = trigger ? (trigger.config as TriggerConfig).event : "comment";
  for (const n of graph.nodes) {
    if (n.type === "ai") {
      add("error", "O bloco de IA está desativado neste ChatFlow. Troque por Mensagem ou Passar para equipe.", n.key);
      continue;
    }
    validateConfig(n, event, add);
    checkVariables(n, add);
  }

  if (trigger && event === "comment" && !graph.nodes.some((n) => n.type === "keyword" || n.type === "router")) {
    add("warning", "Sem bloco de Palavra-chave: o fluxo vai responder a TODO comentário nas publicações escolhidas.", trigger.key);
  }

  // ---------- Busca manual do Direct (padrão: cota da Meta não comporta consulta automática) ----------
  if (trigger && event === "direct") {
    add("warning", "Gatilho de Direct: com a busca manual (padrão), só dispara quando alguém clicar em \"Buscar Direct agora\" na caixa de entrada.", trigger.key);
  }
  for (const n of graph.nodes) {
    if (n.type === "question" || n.type === "button") {
      add("warning", "A resposta do contato chega pelo Direct: com a busca manual (padrão), o fluxo só continua depois de \"Buscar Direct agora\" (ou segue por \"Sem resposta\" no prazo).", n.key);
    }
  }

  // ---------- Regras de mensagens da Meta (por caminho) ----------
  if (trigger && !issues.some((i) => i.level === "error" && i.message.includes("laço"))) {
    checkMessagingRules(trigger, byKey, outgoing, add);
  }

  return issues;
}

function validateConfig(n: FlowNode, event: TriggerConfig["event"], add: (l: Issue["level"], m: string, k?: string | null) => void) {
  const name = NODE_META[n.type].label;
  const hasPlaceholder = (s: string) => s.includes(PLACEHOLDER_LINK);
  switch (n.type) {
    case "trigger": {
      const c = n.config as TriggerConfig;
      if (c.event !== "comment" && c.event !== "direct") add("error", "Escolha o tipo de gatilho.", n.key);
      break;
    }
    case "keyword": {
      const c = n.config as KeywordConfig;
      if (!c.keywords?.some((k) => k.trim())) add("error", "Informe pelo menos uma palavra-chave.", n.key);
      break;
    }
    case "router": {
      const c = n.config as RouterConfig;
      const routes = c.routes ?? [];
      if (routes.length < 2 || routes.length > LIMITS.routerRoutes) add("error", `Entre 2 e ${LIMITS.routerRoutes} grupos de palavras.`, n.key);
      routes.forEach((r, i) => {
        if (!r.keywords?.some((k) => k.trim())) add("error", `Grupo ${i + 1} sem palavra-chave.`, n.key);
      });
      const seen = new Map<string, number>();
      routes.forEach((r, i) =>
        r.keywords.map((k) => k.trim().toLowerCase()).filter(Boolean).forEach((k) => {
          if (seen.has(k) && seen.get(k) !== i) add("warning", `"${k}" aparece em mais de um grupo: vale o primeiro (grupo ${seen.get(k)! + 1}).`, n.key);
          else seen.set(k, i);
        }),
      );
      break;
    }
    case "comment": {
      const c = n.config as CommentConfig;
      if (event !== "comment") add("error", "Responder comentário só funciona com gatilho de comentário.", n.key);
      const replies = (c.replies ?? []).filter((r) => r.trim());
      if (!replies.length) add("error", "Escreva pelo menos uma resposta pública.", n.key);
      if (replies.some((r) => r.length > LIMITS.commentReply)) add("error", `Resposta pública com mais de ${LIMITS.commentReply} caracteres.`, n.key);
      if (replies.some(hasPlaceholder)) add("error", "Troque o link de exemplo pelo link real.", n.key);
      break;
    }
    case "message": {
      const c = n.config as MessageConfig;
      if (!c.text?.trim()) add("error", "A mensagem está vazia.", n.key);
      if ((c.text ?? "").length > LIMITS.messageText) add("error", `Mensagem com mais de ${LIMITS.messageText} caracteres.`, n.key);
      if (hasPlaceholder(c.text ?? "")) add("error", "Troque o link de exemplo pelo link real.", n.key);
      if (c.button) {
        const title = c.button.title?.trim() ?? "";
        if (!title) add("error", "Escreva o texto do botão.", n.key);
        if (title.length > LIMITS.linkButtonTitle) add("error", `Texto do botão com mais de ${LIMITS.linkButtonTitle} caracteres (limite do Instagram).`, n.key);
        if (hasPlaceholder(c.button.url ?? "")) add("error", "Troque o link de exemplo pelo link real.", n.key);
        else if (!isHttpsUrl(c.button.url)) add("error", "Link do botão inválido: use um endereço completo começando com https://.", n.key);
        if ((c.text ?? "").length > LIMITS.buttonTemplateText) {
          add("error", `Mensagem com botão aceita até ${LIMITS.buttonTemplateText} caracteres (limite do Instagram).`, n.key);
        }
      }
      break;
    }
    case "question": {
      const c = n.config as QuestionConfig;
      if (!c.text?.trim()) add("error", "Escreva a pergunta.", n.key);
      if ((c.text ?? "").length > LIMITS.messageText) add("error", `Pergunta com mais de ${LIMITS.messageText} caracteres.`, n.key);
      if (!(c.timeoutHours > 0 && c.timeoutHours <= LIMITS.maxWaitHours)) add("error", `Tempo de espera da resposta entre 1 e ${LIMITS.maxWaitHours} horas.`, n.key);
      if (hasPlaceholder(c.text ?? "")) add("error", "Troque o link de exemplo pelo link real.", n.key);
      break;
    }
    case "button": {
      const c = n.config as ButtonConfig;
      if (!c.text?.trim()) add("error", "Escreva o texto que acompanha os botões.", n.key);
      const opts = c.options ?? [];
      if (opts.length < 1 || opts.length > LIMITS.buttonOptions) add("error", `Entre 1 e ${LIMITS.buttonOptions} botões.`, n.key);
      if (opts.some((o) => !o.trim())) add("error", "Há botão sem texto.", n.key);
      if (opts.some((o) => o.length > LIMITS.buttonLabel)) add("error", `Texto de botão com mais de ${LIMITS.buttonLabel} caracteres (limite do Instagram).`, n.key);
      if (new Set(opts.map((o) => o.trim().toLowerCase())).size !== opts.length) add("error", "Há botões com o mesmo texto.", n.key);
      if (!(c.timeoutHours > 0 && c.timeoutHours <= LIMITS.maxWaitHours)) add("error", `Tempo de espera da resposta entre 1 e ${LIMITS.maxWaitHours} horas.`, n.key);
      if (hasPlaceholder(c.text ?? "")) add("error", "Troque o link de exemplo pelo link real.", n.key);
      break;
    }
    case "condition": {
      const c = n.config as ConditionConfig;
      if (!c.value?.trim()) add("error", "Informe o valor da condição.", n.key);
      break;
    }
    case "wait": {
      const c = n.config as WaitConfig;
      const h = waitHours(c);
      if (!(c.amount > 0) || !Number.isFinite(h)) add("error", "Informe um tempo de espera válido.", n.key);
      else if (h > LIMITS.maxWaitHours) add("error", `Espera máxima de ${LIMITS.maxWaitHours} horas (a janela do Direct é de 24 h).`, n.key);
      break;
    }
    case "tag": {
      const c = n.config as TagConfig;
      if (!c.tag?.trim()) add("error", "Informe a etiqueta.", n.key);
      if ((c.tag ?? "").length > 40) add("error", "Etiqueta com mais de 40 caracteres.", n.key);
      break;
    }
    default:
      break;
  }
  void name;
}

export const waitHours = (c: WaitConfig) => (c.unit === "minutes" ? c.amount / 60 : c.amount);

function hasCycle(nodes: FlowNode[], outgoing: Map<string, Map<string, string>>): boolean {
  const state = new Map<string, 1 | 2>();
  const visit = (k: string): boolean => {
    if (state.get(k) === 1) return true;
    if (state.get(k) === 2) return false;
    state.set(k, 1);
    for (const t of outgoing.get(k)?.values() ?? []) if (visit(t)) return true;
    state.set(k, 2);
    return false;
  };
  return nodes.some((n) => visit(n.key));
}

/**
 * Estado da permissão de envio ao longo de um caminho:
 *  - "window": dentro das 24 h após a última mensagem do contato (pode enviar);
 *  - "private_reply": fluxo de comentário antes da 1ª mensagem (uma resposta privada, até 7 dias);
 *  - "none": já usou a resposta privada; só volta a poder quando o contato responder.
 * hours = tempo desde o início dessa permissão.
 */
type SendState = { mode: "window" | "private_reply" | "none"; hours: number };

const SENDS = new Set(["message", "question", "button", "ai"]);
const WAITS_FOR_REPLY = new Set(["question", "button"]);

function checkMessagingRules(
  trigger: FlowNode,
  byKey: Map<string, FlowNode>,
  outgoing: Map<string, Map<string, string>>,
  add: (l: Issue["level"], m: string, k?: string | null) => void,
) {
  const start: SendState =
    (trigger.config as TriggerConfig).event === "direct" ? { mode: "window", hours: 0 } : { mode: "private_reply", hours: 0 };
  let budget = 20_000; // proteção contra fluxos enormes

  const walk = (key: string, st: SendState) => {
    if (--budget < 0) return;
    const n = byKey.get(key);
    if (!n) return;
    let s = { ...st };

    if (n.type === "wait") s.hours += waitHours(n.config as WaitConfig);

    if (SENDS.has(n.type)) {
      if (s.mode === "none") {
        add(
          "error",
          "A Meta não permite outra mensagem depois da resposta privada até a pessoa responder. Use Pergunta ou Botões antes deste bloco.",
          n.key,
        );
      } else if (s.mode === "window" && s.hours >= LIMITS.directWindowHours) {
        add("error", "Neste ponto já passaram 24 h desde a última mensagem do contato: a Meta bloqueia o envio. Reduza as esperas.", n.key);
      } else if (s.mode === "private_reply" && s.hours >= LIMITS.privateReplyHours) {
        add("error", "A resposta privada precisa sair em até 7 dias após o comentário. Reduza as esperas.", n.key);
      }
      if (s.mode === "private_reply") s = { mode: "none", hours: s.hours };
    }

    const outs = outgoing.get(key);
    if (!outs) return;
    for (const [handle, target] of outs) {
      let next = s;
      if (WAITS_FOR_REPLY.has(n.type)) {
        const timeout = (n.config as QuestionConfig | ButtonConfig).timeoutHours ?? 0;
        // Respondeu: a mensagem do contato abre uma nova janela de 24 h.
        next = handle === "no_reply" ? { ...s, hours: s.hours + timeout } : { mode: "window", hours: 0 };
      }
      walk(target, next);
    }
  };
  walk(trigger.key, start);
  if (budget < 0) add("warning", "Fluxo grande demais para verificar todos os caminhos; parte das regras da Meta não foi conferida.");
}

export const hasErrors = (issues: Issue[]) => issues.some((i) => i.level === "error");

function isHttpsUrl(v: string | undefined): boolean {
  if (!v) return false;
  try {
    const u = new URL(v.trim());
    return u.protocol === "https:" && u.hostname.includes(".");
  } catch {
    return false;
  }
}

/** Textos que aceitam variáveis e o limite de cada um. */
function textsOf(n: FlowNode): { text: string; limit: number }[] {
  switch (n.type) {
    case "comment":
      return (n.config as CommentConfig).replies.map((text) => ({ text, limit: LIMITS.commentReply }));
    case "message": {
      const c = n.config as MessageConfig;
      return [{ text: c.text ?? "", limit: c.button ? LIMITS.buttonTemplateText : LIMITS.messageText }];
    }
    case "question":
    case "button":
      return [{ text: (n.config as QuestionConfig | ButtonConfig).text ?? "", limit: LIMITS.messageText }];
    default:
      return [];
  }
}

function checkVariables(n: FlowNode, add: (l: Issue["level"], m: string, k?: string | null) => void) {
  for (const { text, limit } of textsOf(n)) {
    const unknown = unknownVariables(text);
    if (unknown.length) add("warning", `Variável desconhecida: ${unknown.join(", ")}. Disponível: {usuario}. Do jeito que está, vai aparecer escrita na mensagem.`, n.key);
    const vars = countVariables(text);
    if (vars && text.length <= limit && text.length + vars * USERNAME_MAX > limit) {
      add("warning", "Com um @ longo no lugar de {usuario}, o texto pode passar do limite do Instagram.", n.key);
    }
  }
}
