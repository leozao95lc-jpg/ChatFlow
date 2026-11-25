/**
 * Janela de resposta do Direct: a Meta só permite responder até 24 horas depois
 * da última mensagem enviada PELO CONTATO. Sem aprovação da Meta (Human Agent),
 * não há como estender. O ChatFlow bloqueia o envio fora da janela em vez de
 * deixar a Meta recusar.
 */
export const REPLY_WINDOW_MS = 24 * 60 * 60 * 1000;

export type ReplyWindow =
  | { open: true; closesAt: Date; remainingMs: number }
  | { open: false; reason: "never" | "expired"; closedAt: Date | null };

export function replyWindow(lastInboundAt: string | null, now = new Date()): ReplyWindow {
  if (!lastInboundAt) return { open: false, reason: "never", closedAt: null };
  const closesAt = new Date(new Date(lastInboundAt).getTime() + REPLY_WINDOW_MS);
  const remainingMs = closesAt.getTime() - now.getTime();
  return remainingMs > 0 ? { open: true, closesAt, remainingMs } : { open: false, reason: "expired", closedAt: closesAt };
}

export function formatRemaining(ms: number): string {
  const totalMin = Math.max(0, Math.floor(ms / 60_000));
  const h = Math.floor(totalMin / 60);
  const m = totalMin % 60;
  return h > 0 ? `${h} h ${String(m).padStart(2, "0")} min` : `${m} min`;
}
