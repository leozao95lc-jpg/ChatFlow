import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import type { WebhookEvent } from "@/lib/meta/webhook-events";

export type EventSource = "webhook" | "polling";

/**
 * Grava eventos em webhook_events. A chave única (event_key) descarta repetições:
 * reenvio da Meta, ou a mesma mensagem vinda por webhook e por consulta.
 * Devolve quantos eram novos.
 */
export async function storeEvents(
  db: SupabaseClient,
  events: WebhookEvent[],
  source: EventSource,
): Promise<{ stored: number; duplicates: number }> {
  if (events.length === 0) return { stored: 0, duplicates: 0 };

  // Associa cada evento ao workspace da conta que o recebeu.
  const igIds = [...new Set(events.map((e) => e.accountId))];
  const { data: accounts, error: accErr } = await db
    .from("connected_accounts")
    .select("ig_user_id, workspace_id")
    .in("ig_user_id", igIds);
  if (accErr) throw new Error(`Falha ao buscar contas: ${accErr.message}`);
  const wsByIg = new Map((accounts ?? []).map((a) => [a.ig_user_id as string, a.workspace_id as string]));

  // A mesma chave pode vir duas vezes no mesmo lote.
  const unique = [...new Map(events.map((e) => [e.key, e])).values()];
  const rows = unique.map((e) => ({
    workspace_id: wsByIg.get(e.accountId) ?? null,
    account_ig_id: e.accountId,
    source,
    event_key: e.key,
    field: e.field,
    kind: e.kind,
    sender_ig_id: e.senderId,
    is_echo: e.isEcho,
    // Eventos de contas não conectadas ficam registrados, mas não serão processados.
    status: wsByIg.has(e.accountId) ? "received" : "ignored",
    payload: {
      text: e.text,
      sender_username: e.senderUsername,
      recipient_ig_id: e.recipientId,
      recipient_username: e.recipientUsername,
      raw: e.raw,
    },
    occurred_at: e.occurredAt,
  }));

  const { data, error } = await db
    .from("webhook_events")
    .upsert(rows, { onConflict: "event_key", ignoreDuplicates: true })
    .select("id");
  if (error) throw new Error(`Falha ao gravar eventos: ${error.message}`);
  const stored = data?.length ?? 0;
  return { stored, duplicates: events.length - stored };
}

/**
 * Transforma eventos recebidos em contatos, conversas e mensagens (função
 * process_pending_events no banco). Seguro para rodar em paralelo.
 */
export async function processPendingEvents(
  db: SupabaseClient,
  max = 200,
): Promise<{ processed: number; ignored: number; failed: number }> {
  const { data, error } = await db.rpc("process_pending_events", { max_events: max });
  if (error) throw new Error(`Falha ao processar eventos: ${error.message}`);
  return data as { processed: number; ignored: number; failed: number };
}
