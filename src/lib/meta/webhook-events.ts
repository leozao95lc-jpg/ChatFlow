/**
 * Interpretação dos eventos do Instagram, vindos do webhook ou da consulta
 * periódica. Os dois caminhos geram a mesma chave (event_key) para a mesma
 * mensagem, então o banco descarta a cópia que chegar depois.
 */

export type WebhookEvent = {
  key: string;
  kind: "comentario" | "mensagem" | "outro";
  field: string;
  /** Conta profissional que recebeu o evento. */
  accountId: string;
  senderId: string | null;
  senderUsername: string | null;
  text: string | null;
  /** Destinatário: em mensagens enviadas pela conta (eco), é o contato. */
  recipientId: string | null;
  recipientUsername: string | null;
  /** Mensagem enviada pela própria conta (eco), não por um contato. */
  isEcho: boolean;
  occurredAt: string;
  /** Trecho original do evento, guardado para reprocessamento. */
  raw: unknown;
};

type Json = Record<string, unknown>;
const obj = (v: unknown): Json => (v && typeof v === "object" ? (v as Json) : {});
const str = (v: unknown): string | null => (typeof v === "string" || typeof v === "number" ? String(v) : null);

export function toIso(v: unknown, fallback = new Date()): string {
  if (typeof v === "string" && Number.isNaN(Number(v))) {
    const d = new Date(v.replace(/([+-]\d{2})(\d{2})$/, "$1:$2"));
    if (!Number.isNaN(d.getTime())) return d.toISOString();
  }
  const n = Number(v);
  if (!Number.isFinite(n) || n <= 0) return fallback.toISOString();
  // A Meta envia segundos em "entry.time" e milissegundos em "messaging.timestamp".
  return new Date(n < 1e12 ? n * 1000 : n).toISOString();
}

export const messageKey = (mid: string) => `messages:${mid}`;

export function parseWebhookPayload(payload: unknown): WebhookEvent[] {
  const root = obj(payload);
  if (root.object !== "instagram" || !Array.isArray(root.entry)) return [];
  const events: WebhookEvent[] = [];

  for (const rawEntry of root.entry) {
    const entry = obj(rawEntry);
    const accountId = str(entry.id) ?? "";

    // Comentários (e demais campos no formato "changes")
    for (const rawChange of Array.isArray(entry.changes) ? entry.changes : []) {
      const change = obj(rawChange);
      const field = str(change.field) ?? "desconhecido";
      const value = obj(change.value);
      const from = obj(value.from);
      const isComment = field === "comments" || field === "live_comments";
      events.push({
        key: `${field}:${str(value.id) ?? `${accountId}:${str(entry.time)}`}`,
        kind: isComment ? "comentario" : "outro",
        field,
        accountId,
        senderId: str(from.id),
        senderUsername: str(from.username),
        text: str(value.text),
        recipientId: null,
        recipientUsername: null,
        isEcho: str(from.id) === accountId,
        occurredAt: toIso(entry.time),
        raw: change,
      });
    }

    // Mensagens do Direct (formato "messaging")
    for (const rawMsg of Array.isArray(entry.messaging) ? entry.messaging : []) {
      const msg = obj(rawMsg);
      const message = obj(msg.message);
      const hasMessage = "message" in msg;
      const field = hasMessage
        ? "messages"
        : "postback" in msg
          ? "messaging_postbacks"
          : "reaction" in msg
            ? "message_reactions"
            : "read" in msg
              ? "messaging_seen"
              : "messaging";
      const senderId = str(obj(msg.sender).id);
      const mid = str(message.mid);
      events.push({
        key: hasMessage && mid ? messageKey(mid) : `${field}:${senderId}:${str(msg.timestamp)}`,
        kind: hasMessage ? "mensagem" : "outro",
        field,
        accountId,
        senderId,
        senderUsername: null, // o webhook de mensagens não traz @usuário, só o ID
        text: str(message.text),
        recipientId: str(obj(msg.recipient).id),
        recipientUsername: null,
        isEcho: message.is_echo === true,
        occurredAt: toIso(msg.timestamp ?? entry.time),
        raw: msg,
      });
    }
  }
  return events;
}
