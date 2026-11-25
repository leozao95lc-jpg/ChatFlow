/** Rótulos em português dos valores guardados no banco. */

export type ContactStatus = "new" | "in_progress" | "qualified" | "closed";
export type ContactSource = "comment" | "direct" | "story" | "manual";
export type Handler = "automation" | "ai" | "human";
export type SenderType = "contact" | "automation" | "ai" | "human";

export const CONTACT_STATUS: Record<ContactStatus, { label: string; variant: "accent" | "primary" | "success" | "neutral" }> = {
  new: { label: "Novo", variant: "accent" },
  in_progress: { label: "Em atendimento", variant: "primary" },
  qualified: { label: "Qualificado", variant: "success" },
  closed: { label: "Encerrado", variant: "neutral" },
};

export const CONTACT_SOURCE: Record<ContactSource, string> = {
  comment: "Comentário",
  direct: "Direct",
  story: "Story",
  manual: "Manual",
};

export const HANDLER: Record<Handler, { label: string; variant: "accent" | "primary" | "success" }> = {
  automation: { label: "Automação", variant: "accent" },
  ai: { label: "IA", variant: "primary" },
  human: { label: "Equipe", variant: "success" },
};

export const isContactStatus = (v: unknown): v is ContactStatus => typeof v === "string" && v in CONTACT_STATUS;
export const isContactSource = (v: unknown): v is ContactSource => typeof v === "string" && v in CONTACT_SOURCE;

/** Nome exibível de um contato. */
export const contactDisplay = (c: { name?: string | null; username?: string | null; ig_scoped_id?: string | null }) =>
  c.name || (c.username ? `@${c.username}` : `Contato ${String(c.ig_scoped_id ?? "").slice(-6)}`);
