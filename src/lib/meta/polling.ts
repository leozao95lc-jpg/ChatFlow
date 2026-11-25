import { graphGet } from "./graph";
import { messageKey, toIso, type WebhookEvent } from "./webhook-events";

/**
 * Consulta periódica do Direct. Existe porque, no teste de 19/11/2026, o webhook
 * de mensagens não foi entregue sem App Review, mas a API de conversas devolvia
 * as mensagens. Gera eventos no mesmo formato do webhook.
 */

type GraphMessage = {
  id: string;
  message?: string;
  created_time: string;
  from?: { id?: string; username?: string };
  to?: { data?: { id?: string; username?: string }[] };
};
type GraphConversation = { id: string; updated_time: string; messages?: { data?: GraphMessage[] } };
type ConversationsResponse = { data?: GraphConversation[] };

/** Margem para não perder mensagens que chegam enquanto a consulta roda. */
export const POLL_OVERLAP_MS = 5 * 60_000;
/** Primeira consulta de uma conta: só as últimas 24 h (janela em que ainda dá para responder). */
export const FIRST_POLL_WINDOW_MS = 24 * 60 * 60_000;

export function pollSince(lastPolledAt: string | null, now = new Date()): Date {
  if (!lastPolledAt) return new Date(now.getTime() - FIRST_POLL_WINDOW_MS);
  return new Date(new Date(lastPolledAt).getTime() - POLL_OVERLAP_MS);
}

export function conversationsToEvents(resp: ConversationsResponse, accountIgId: string, since: Date): WebhookEvent[] {
  const events: WebhookEvent[] = [];
  for (const conv of resp.data ?? []) {
    if (new Date(toIso(conv.updated_time)) < since) continue;
    for (const m of conv.messages?.data ?? []) {
      const occurredAt = toIso(m.created_time);
      if (new Date(occurredAt) < since) continue;
      const senderId = m.from?.id ?? null;
      events.push({
        key: messageKey(m.id),
        kind: "mensagem",
        field: "messages",
        accountId: accountIgId,
        senderId,
        senderUsername: m.from?.username ?? null,
        text: m.message ?? null,
        recipientId: m.to?.data?.[0]?.id ?? null,
        recipientUsername: m.to?.data?.[0]?.username ?? null,
        isEcho: senderId === accountIgId,
        occurredAt,
        raw: { conversation_id: conv.id, ...m },
      });
    }
  }
  return events;
}

/**
 * Busca em duas etapas, porque a API de conversas da Meta recusa ou demora demais
 * em pedidos grandes (no teste real: "Please reduce the amount of data" e timeout
 * com 20 conversas × 20 mensagens):
 *   1. lista leve das conversas mais recentes (só id e data de atualização);
 *   2. mensagens apenas das conversas atualizadas desde a última consulta.
 * Consultando a cada minuto, a etapa 2 costuma envolver 0 ou 1 conversa.
 * Se qualquer pedido falhar, a consulta inteira falha e last_polled_at não avança:
 * a próxima rodada cobre o mesmo período, sem perder mensagens.
 */
export const MAX_CONVERSATIONS = 10;
export const MESSAGES_PER_CONVERSATION = 10;
const TIMEOUT_MS = 20_000;

type ConversationRef = { id: string; updated_time: string };

/** Última atualização vista de cada conversa (id → updated_time). */
export type PollCursor = Record<string, string>;

/**
 * Busca o Direct gastando o mínimo da cota da Meta: 1 chamada para a lista e 1 por
 * conversa que REALMENTE mudou desde a última consulta (comparando com o cursor),
 * em vez de repetir as conversas da margem de segurança a cada minuto.
 */
export async function pollDirect(
  accountIgId: string,
  token: string,
  since: Date,
  cursor: PollCursor = {},
  fetchImpl?: typeof fetch,
): Promise<{ events: WebhookEvent[]; cursor: PollCursor }> {
  const list = await graphGet<{ data?: ConversationRef[] }>(
    `/${accountIgId}/conversations`,
    token,
    { platform: "instagram", fields: "id,updated_time", limit: String(MAX_CONVERSATIONS) },
    fetchImpl,
    TIMEOUT_MS,
  );
  const refs = list.data ?? [];
  const changed = refs.filter((c) => new Date(toIso(c.updated_time)) >= since && cursor[c.id] !== c.updated_time);

  const conversations: GraphConversation[] = [];
  for (const c of changed) {
    const full = await graphGet<GraphConversation>(
      `/${c.id}`,
      token,
      { fields: `updated_time,messages.limit(${MESSAGES_PER_CONVERSATION}){id,message,created_time,from,to}` },
      fetchImpl,
      TIMEOUT_MS,
    );
    conversations.push({ ...full, id: c.id, updated_time: full.updated_time ?? c.updated_time });
  }
  // O cursor só é salvo se tudo deu certo (quem chama descarta em caso de erro).
  const next: PollCursor = {};
  for (const c of refs) next[c.id] = c.updated_time;
  return { events: conversationsToEvents({ data: conversations }, accountIgId, since), cursor: next };
}

/** Versão sem cursor (scripts e testes). */
export async function fetchRecentDirectEvents(
  accountIgId: string,
  token: string,
  since: Date,
  fetchImpl?: typeof fetch,
): Promise<WebhookEvent[]> {
  return (await pollDirect(accountIgId, token, since, {}, fetchImpl)).events;
}

/** Cota da Meta acima disso: consulta a cada 3 min em vez de 1, para sobrar para os envios. */
export const HIGH_USAGE_PCT = 75;
const SLOW_POLL_MS = 3 * 60_000;

/** Por que pular a consulta agora (ou null para consultar). */
export function skipReason(
  acc: { rate_limited_until?: string | null; meta_usage_pct?: number | null; last_polled_at: string | null },
  now: Date,
): string | null {
  if (acc.rate_limited_until && new Date(acc.rate_limited_until) > now) {
    return `Limite de chamadas da Meta: pausado até ${acc.rate_limited_until}`;
  }
  if ((acc.meta_usage_pct ?? 0) >= HIGH_USAGE_PCT && acc.last_polled_at
      && now.getTime() - new Date(acc.last_polled_at).getTime() < SLOW_POLL_MS) {
    return `Cota da Meta em ${acc.meta_usage_pct}%: consulta mais espaçada`;
  }
  return null;
}
