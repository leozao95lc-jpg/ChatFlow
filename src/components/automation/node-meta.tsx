import {
  CircleHelp,
  Clock,
  Flag,
  GitBranch,
  Hand,
  Hash,
  ListTree,
  MessageSquare,
  MousePointerClick,
  Send,
  Sparkles,
  Tag,
  Zap,
  type LucideIcon,
} from "lucide-react";
import type {
  ButtonConfig,
  CommentConfig,
  ConditionConfig,
  KeywordConfig,
  MessageConfig,
  NodeType,
  QuestionConfig,
  RouterConfig,
  TagConfig,
  TriggerConfig,
  WaitConfig,
} from "@/lib/automation/types";

export const NODE_ICON: Record<NodeType, { icon: LucideIcon; color: string }> = {
  trigger: { icon: Zap, color: "text-warning bg-warning/15" },
  keyword: { icon: Hash, color: "text-accent bg-accent/15" },
  router: { icon: ListTree, color: "text-accent bg-accent/15" },
  comment: { icon: MessageSquare, color: "text-accent bg-accent/15" },
  message: { icon: Send, color: "text-primary bg-primary/15" },
  question: { icon: CircleHelp, color: "text-primary bg-primary/15" },
  button: { icon: MousePointerClick, color: "text-primary bg-primary/15" },
  condition: { icon: GitBranch, color: "text-accent bg-accent/15" },
  wait: { icon: Clock, color: "text-muted bg-surface-3" },
  ai: { icon: Sparkles, color: "text-primary bg-primary/15" },
  tag: { icon: Tag, color: "text-success bg-success/15" },
  handoff: { icon: Hand, color: "text-success bg-success/15" },
  end: { icon: Flag, color: "text-muted bg-surface-3" },
};

const RULES: Record<ConditionConfig["rule"], string> = {
  has_tag: "tem a etiqueta",
  status_is: "status é",
  source_is: "origem é",
  last_message_contains: "última mensagem contém",
};

/** Resumo de uma linha mostrado dentro do bloco. */
export function nodeSummary(type: NodeType, config: unknown): string {
  switch (type) {
    case "trigger": {
      const c = config as TriggerConfig;
      if (c.event === "direct") return "Mensagem recebida no Direct";
      return c.mediaIds?.length ? `Comentário em ${c.mediaIds.length} publicação(ões)` : "Comentário em qualquer publicação";
    }
    case "keyword": {
      const c = config as KeywordConfig;
      return c.keywords?.filter(Boolean).length ? c.keywords.filter(Boolean).map((k) => `“${k}”`).join(", ") : "Sem palavras";
    }
    case "router": {
      const c = config as RouterConfig;
      return `${c.routes?.length ?? 0} grupos de palavras`;
    }
    case "comment":
      return (config as CommentConfig).replies?.find((r) => r.trim()) ?? "Sem resposta";
    case "message": {
      const c = config as MessageConfig;
      return `${c.text || "Mensagem vazia"}${c.button?.title ? ` · [${c.button.title}]` : ""}`;
    }
    case "question":
      return (config as QuestionConfig).text || "Pergunta vazia";
    case "button": {
      const c = config as ButtonConfig;
      return c.text || `${c.options?.length ?? 0} botões`;
    }
    case "condition": {
      const c = config as ConditionConfig;
      return `Se ${RULES[c.rule] ?? c.rule} “${c.value || "…"}”`;
    }
    case "wait": {
      const c = config as WaitConfig;
      return `${c.amount} ${c.unit === "minutes" ? "min" : "h"}`;
    }
    case "ai":
      return "Responde com a base de conhecimento";
    case "tag": {
      const c = config as TagConfig;
      return `${c.action === "add" ? "+" : "−"} ${c.tag || "…"}`;
    }
    case "handoff":
      return "Passa para a equipe";
    case "end":
      return "Fim";
  }
}
