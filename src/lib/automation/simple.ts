/**
 * Modo simples: o formulário "palavras → resposta pública → mensagem com link".
 * Por baixo gera o MESMO fluxo que o editor avançado (o motor não muda). Um fluxo
 * só abre no modo simples se tiver exatamente esse formato.
 */
import type { CommentConfig, FlowGraph, FlowNode, KeywordConfig, MessageConfig, TagConfig, TriggerConfig } from "./types";

export type SimpleConfig = {
  accountId: string | null;
  /** Vazio = todas as publicações. */
  mediaIds: string[];
  keywords: string[];
  /** Respostas públicas (o ChatFlow sorteia uma). Vazio = não responde em público. */
  replies: string[];
  message: string;
  buttonTitle: string;
  link: string;
  /** Etiqueta para o contato. Vazio = sem etiqueta. */
  tag: string;
};

export const SIMPLE_MODELS = {
  keywords: ["quero", "eu quero", "link", "me manda", "info", "sim"],
  replies: [
    "{usuario} te mandei no Direct! 📩",
    "Enviado, {usuario}! Confere o Direct 😉",
    "Prontinho, {usuario}! Dá uma olhada no Direct ✨",
    "{usuario} já está no seu Direct! 💜 Se não aparecer, olhe em Solicitações de mensagem.",
  ],
  messages: [
    "Oi {usuario}! Aqui está o material que você pediu 👇",
    "Oi {usuario}! Que bom que você se interessou 💜 Toque no botão abaixo para acessar:",
    "Prometido é devido! 🎁 Seu link está aqui:",
    "Oi {usuario}! Separei isso para você. Qualquer dúvida, é só responder aqui 😊",
  ],
  buttons: ["Acessar", "Baixar agora", "Quero ver", "Abrir o link", "Ver o material"],
} as const;

const KEYS = { trigger: "gatilho", keyword: "palavra", comment: "publico", message: "link", tag: "etiqueta", end: "fim", noMatch: "fim_sem" };

export function buildSimpleGraph(c: SimpleConfig): FlowGraph {
  const trigger: TriggerConfig = { event: "comment", accountId: c.accountId, mediaIds: c.mediaIds };
  const replies = c.replies.map((r) => r.trim()).filter(Boolean);
  const tag = c.tag.trim();
  const nodes: FlowNode[] = [
    { key: KEYS.trigger, type: "trigger", config: trigger, x: 0, y: 0 },
    { key: KEYS.keyword, type: "keyword", config: { keywords: c.keywords, match: "contains", stretch: true } satisfies KeywordConfig, x: 0, y: 140 },
  ];
  const chain: string[] = [];
  let y = 300;
  if (replies.length) {
    nodes.push({ key: KEYS.comment, type: "comment", config: { replies } satisfies CommentConfig, x: -160, y });
    chain.push(KEYS.comment);
    y += 150;
  }
  nodes.push({
    key: KEYS.message,
    type: "message",
    config: { text: c.message, button: { title: c.buttonTitle, url: c.link } } satisfies MessageConfig,
    x: -160,
    y,
  });
  chain.push(KEYS.message);
  y += 150;
  if (tag) {
    nodes.push({ key: KEYS.tag, type: "tag", config: { action: "add", tag } satisfies TagConfig, x: -160, y });
    chain.push(KEYS.tag);
    y += 150;
  }
  nodes.push({ key: KEYS.end, type: "end", config: {}, x: -160, y });
  chain.push(KEYS.end);
  nodes.push({ key: KEYS.noMatch, type: "end", config: {}, x: 200, y: 300 });

  const edges = [
    { source: KEYS.trigger, target: KEYS.keyword, handle: "next" },
    { source: KEYS.keyword, target: chain[0], handle: "match" },
    { source: KEYS.keyword, target: KEYS.noMatch, handle: "no_match" },
    ...chain.slice(1).map((target, i) => ({ source: chain[i], target, handle: "next" })),
  ];
  return { nodes, edges };
}

/** Lê um fluxo como formulário; null se ele não tiver o formato do modo simples. */
export function graphToSimple(g: FlowGraph): SimpleConfig | null {
  const by = new Map(g.nodes.map((n) => [n.key, n]));
  const trig = by.get(KEYS.trigger);
  const kw = by.get(KEYS.keyword);
  const msg = by.get(KEYS.message);
  if (trig?.type !== "trigger" || kw?.type !== "keyword" || msg?.type !== "message") return null;
  const t = trig.config as TriggerConfig;
  const k = kw.config as KeywordConfig;
  const m = msg.config as MessageConfig;
  if (t.event !== "comment" || k.match !== "contains" || !m.button) return null;
  const comment = by.get(KEYS.comment);
  const tag = by.get(KEYS.tag);
  if (comment && comment.type !== "comment") return null;
  if (tag && (tag.type !== "tag" || (tag.config as TagConfig).action !== "add")) return null;

  const cfg: SimpleConfig = {
    accountId: t.accountId ?? null,
    mediaIds: t.mediaIds ?? [],
    keywords: k.keywords,
    replies: comment ? (comment.config as CommentConfig).replies : [],
    message: m.text,
    buttonTitle: m.button.title,
    link: m.button.url,
    tag: tag ? (tag.config as TagConfig).tag : "",
  };
  // Só é "simples" se reconstruir exatamente o mesmo fluxo (nada editado à mão no avançado).
  const rebuilt = buildSimpleGraph(cfg);
  const sig = (x: FlowGraph) =>
    JSON.stringify({
      n: x.nodes.map((n) => [n.key, n.type]).sort(),
      e: x.edges.map((e) => `${e.source}|${e.handle}|${e.target}`).sort(),
    });
  if (sig(rebuilt) !== sig(g) || k.stretch !== true) return null;
  return cfg;
}

/** Bloco do fluxo → caixa do formulário (para mostrar os erros no lugar certo). */
export const SIMPLE_FIELD_BY_NODE: Record<string, "keywords" | "replies" | "message" | "tag" | "posts"> = {
  [KEYS.trigger]: "posts",
  [KEYS.keyword]: "keywords",
  [KEYS.comment]: "replies",
  [KEYS.message]: "message",
  [KEYS.tag]: "tag",
};
