import { GraphError, graphPost } from "./graph";

/** Limite de texto de uma mensagem do Instagram (Direct). */
export const MAX_MESSAGE_LENGTH = 1000;

export type SendResult = { recipientId: string; messageId: string };

/** Envia texto no Direct para um contato (IGSID) a partir da conta conectada. */
export async function sendDirectText(
  accountIgId: string,
  token: string,
  recipientIgId: string,
  text: string,
  fetchImpl?: typeof fetch,
): Promise<SendResult> {
  const r = await graphPost<{ recipient_id: string; message_id: string }>(
    `/${accountIgId}/messages`,
    token,
    { recipient: { id: recipientIgId }, message: { text } },
    fetchImpl,
  );
  return { recipientId: r.recipient_id, messageId: r.message_id };
}

/** Traduz erros comuns da Meta para mensagens que a equipe entende. */
export function explainSendError(err: unknown): string {
  if (err instanceof GraphError) {
    if (err.isOutsideWindow) return "A Meta recusou o envio: fora da janela de 24 horas desde a última mensagem do contato.";
    if (err.isAuthError) return "O token da conta expirou ou perdeu permissão. Cole um token novo em Conexão Instagram.";
    if (err.code === 551 || err.subcode === 1545041) return "Esta pessoa não está disponível para receber mensagens.";
    if (err.isRateLimit) return `Limite de chamadas da Meta atingido. Tente de novo em ${err.retryAfterMinutes} min.`;
    return `A Meta recusou o envio: ${err.message}`;
  }
  if (err instanceof TypeError && /fetch failed/i.test(err.message)) {
    return "Sem conexão com a Meta. Verifique a internet e tente de novo.";
  }
  if (err instanceof Error && /timeout|aborted/i.test(err.message)) return "A Meta não respondeu a tempo. A mensagem pode não ter sido enviada; confira no Instagram antes de reenviar.";
  return "Não foi possível enviar a mensagem.";
}
