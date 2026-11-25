import { PLACEHOLDER_LINK, type FlowGraph, type TriggerConfig } from "./types";
import { buildSimpleGraph, SIMPLE_MODELS } from "./simple";

export type TemplateId = "blank" | "comment_link";

export const TEMPLATES: Record<TemplateId, { name: string; description: string }> = {
  comment_link: {
    name: "Comentário → link no Direct",
    description: "Formulário simples: palavras no comentário, resposta pública e mensagem com botão de link no Direct.",
  },
  blank: { name: "Nova automação", description: "Começa só com o Gatilho." },
};

export function templateGraph(id: TemplateId): { name: string; triggerConfig: TriggerConfig; graph: FlowGraph } {
  const triggerConfig: TriggerConfig = { event: "comment", accountId: null, mediaIds: [] };
  if (id === "blank") {
    return {
      name: TEMPLATES.blank.name,
      triggerConfig,
      graph: { nodes: [{ key: "gatilho", type: "trigger", config: triggerConfig, x: 0, y: 0 }], edges: [] },
    };
  }
  return {
    name: TEMPLATES.comment_link.name,
    triggerConfig,
    graph: buildSimpleGraph({
      accountId: null,
      mediaIds: [],
      keywords: ["quero"],
      replies: [SIMPLE_MODELS.replies[0], SIMPLE_MODELS.replies[3], SIMPLE_MODELS.replies[1]],
      message: SIMPLE_MODELS.messages[0],
      buttonTitle: "Acessar",
      link: PLACEHOLDER_LINK,
      tag: "lead",
    }),
  };
}
