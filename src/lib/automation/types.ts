/**
 * Modelo das automações: tipos de bloco, configurações e saídas.
 * Compartilhado pelo editor (navegador), pela validação no servidor e pelo
 * motor de execução (Fase 5).
 */

export type NodeType =
  | "trigger"
  | "keyword"
  | "router"
  | "comment"
  | "message"
  | "question"
  | "button"
  | "condition"
  | "wait"
  | "ai"
  | "tag"
  | "handoff"
  | "end";

export type TriggerConfig = {
  /** De onde vem a interação que inicia o fluxo. */
  event: "comment" | "direct";
  /** Conta conectada que a automação escuta (nulo = primeira conta do workspace). */
  accountId: string | null;
  /** Em quais publicações vale (só para comentários). Vazio = todas. */
  mediaIds: string[];
};
export type KeywordConfig = {
  keywords: string[];
  match: "contains" | "exact" | "starts_with";
  /** Letras esticadas contam: "querooo" e "queeero" valem como "quero". */
  stretch?: boolean;
};
/** Várias palavras-chave, cada grupo com a sua saída. Vale o primeiro grupo que bater. */
export type RouterConfig = { routes: { keywords: string[] }[]; match: KeywordConfig["match"] };
/** Botão de link (abre o site). Só web_url: botões que respondem dependem do Direct automático. */
export type LinkButton = { title: string; url: string };
export type CommentConfig = { replies: string[] };
export type MessageConfig = { text: string; button?: LinkButton | null };
export type QuestionConfig = { text: string; saveAs: string; timeoutHours: number };
export type ButtonConfig = { text: string; options: string[]; timeoutHours: number };
export type ConditionConfig = {
  rule: "has_tag" | "status_is" | "source_is" | "last_message_contains";
  value: string;
};
export type WaitConfig = { amount: number; unit: "minutes" | "hours" };
export type AiConfig = { instructions: string };
export type TagConfig = { action: "add" | "remove"; tag: string };
export type HandoffConfig = { note: string };
export type EndConfig = Record<string, never>;

export type ConfigByType = {
  trigger: TriggerConfig;
  keyword: KeywordConfig;
  router: RouterConfig;
  comment: CommentConfig;
  message: MessageConfig;
  question: QuestionConfig;
  button: ButtonConfig;
  condition: ConditionConfig;
  wait: WaitConfig;
  ai: AiConfig;
  tag: TagConfig;
  handoff: HandoffConfig;
  end: EndConfig;
};

export type FlowNode<T extends NodeType = NodeType> = {
  key: string;
  type: T;
  config: ConfigByType[T];
  x: number;
  y: number;
};
export type FlowEdge = { source: string; target: string; handle: string | null };
export type FlowGraph = { nodes: FlowNode[]; edges: FlowEdge[] };

export type Handle = { id: string; label: string | null };

/** Saídas de cada bloco. Blocos com uma saída só usam o id "next". */
export function handlesFor(node: Pick<FlowNode, "type" | "config">): Handle[] {
  switch (node.type) {
    case "end":
    case "handoff":
      return [];
    case "keyword":
      return [
        { id: "match", label: "Contém" },
        { id: "no_match", label: "Não contém" },
      ];
    case "router": {
      const routes = (node.config as RouterConfig).routes ?? [];
      return [
        ...routes.map((r, i) => ({ id: `route_${i}`, label: r.keywords.find((k) => k.trim())?.trim() || `Grupo ${i + 1}` })),
        { id: "no_match", label: "Nenhuma" },
      ];
    }
    case "condition":
      return [
        { id: "true", label: "Sim" },
        { id: "false", label: "Não" },
      ];
    case "question":
      return [
        { id: "answered", label: "Respondeu" },
        { id: "no_reply", label: "Sem resposta" },
      ];
    case "button": {
      const options = (node.config as ButtonConfig).options ?? [];
      return [...options.map((label, i) => ({ id: `option_${i}`, label: label || `Opção ${i + 1}` })), { id: "no_reply", label: "Sem resposta" }];
    }
    case "ai":
      return [
        { id: "resolved", label: "Resolveu" },
        { id: "handoff", label: "Precisa de humano" },
      ];
    default:
      return [{ id: "next", label: null }];
  }
}

export const NODE_META: Record<NodeType, { label: string; description: string }> = {
  trigger: { label: "Gatilho", description: "O que inicia o fluxo" },
  keyword: { label: "Palavra-chave", description: "Divide pelo texto recebido" },
  router: { label: "Várias palavras-chave", description: "Uma saída para cada palavra" },
  comment: { label: "Responder comentário", description: "Resposta pública no post" },
  message: { label: "Mensagem", description: "Envia texto no Direct" },
  question: { label: "Pergunta", description: "Pergunta e espera a resposta" },
  button: { label: "Botões", description: "Opções de resposta rápida" },
  condition: { label: "Condição", description: "Divide por dados do contato" },
  wait: { label: "Espera", description: "Aguarda antes de seguir" },
  ai: { label: "Inteligência artificial", description: "IA responde com a base de conhecimento" },
  tag: { label: "Etiqueta", description: "Adiciona ou remove etiqueta" },
  handoff: { label: "Transferir para humano", description: "Passa a conversa para a equipe" },
  end: { label: "Encerrar", description: "Fim do fluxo" },
};

/** Limites da Meta e do produto. */
export const LIMITS = {
  messageText: 1000,
  /** Texto de mensagem com botão (modelo de botão da Meta). */
  buttonTemplateText: 640,
  linkButtonTitle: 20,
  routerRoutes: 6,
  commentReply: 2200,
  buttonOptions: 13,
  buttonLabel: 20,
  /** Janela do Direct: só se responde até 24 h após a última mensagem do contato. */
  directWindowHours: 24,
  /** Resposta privada a comentário: até 7 dias após o comentário. */
  privateReplyHours: 7 * 24,
  maxWaitHours: 23,
  maxNodes: 60,
  /** Modo simples. */
  keywords: 30,
  commentReplies: 5,
  tagName: 40,
} as const;

/** Texto que os modelos trazem no lugar do link real. */
export const PLACEHOLDER_LINK = "https://SEU-LINK-AQUI";

export function defaultConfig<T extends NodeType>(type: T): ConfigByType[T] {
  const d: { [K in NodeType]: ConfigByType[K] } = {
    trigger: { event: "comment", accountId: null, mediaIds: [] },
    keyword: { keywords: [], match: "contains" },
    router: { routes: [{ keywords: [] }, { keywords: [] }], match: "contains" },
    comment: { replies: [""] },
    message: { text: "", button: null },
    question: { text: "", saveAs: "", timeoutHours: 23 },
    button: { text: "", options: ["Sim", "Não"], timeoutHours: 23 },
    condition: { rule: "has_tag", value: "" },
    wait: { amount: 10, unit: "minutes" },
    ai: { instructions: "" },
    tag: { action: "add", tag: "" },
    handoff: { note: "" },
    end: {},
  };
  return structuredClone(d[type]);
}

export const NODE_TYPES = Object.keys(NODE_META) as NodeType[];
export const isNodeType = (v: unknown): v is NodeType => typeof v === "string" && v in NODE_META;
