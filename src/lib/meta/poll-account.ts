import type { SupabaseClient } from "@supabase/supabase-js";
import { decryptToken } from "@/lib/crypto/token";
import { GraphError, takeLastUsage } from "@/lib/meta/graph";
import { pollDirect, pollSince, skipReason, type PollCursor } from "@/lib/meta/polling";
import { storeEvents } from "@/lib/events/store";

/**
 * Consulta automática do Direct a cada minuto: DESLIGADA por padrão.
 * O app da Meta em modo Desenvolvimento tem cota de chamadas muito pequena
 * (erro #4) e a consulta a cada minuto a esgota, bloqueando também os envios.
 * Para religar: DIRECT_AUTO_POLL=on nas variáveis da Vercel.
 */
export const directAutoPoll = () => process.env.DIRECT_AUTO_POLL === "on";

export type PollAccountRow = {
  id: string;
  ig_user_id: string;
  username: string | null;
  last_polled_at: string | null;
  rate_limited_until?: string | null;
  meta_usage_pct?: number | null;
  poll_cursor?: PollCursor | null;
  account_credentials: { token_encrypted: string } | null;
};

export const POLL_ACCOUNT_COLUMNS =
  "id, ig_user_id, username, last_polled_at, rate_limited_until, meta_usage_pct, poll_cursor, account_credentials(token_encrypted)";

export type PollAccountResult =
  | { account: string; stored: number; duplicates: number }
  | { account: string; skipped: string }
  | { account: string; error: string; rateLimitedUntil?: string };

/** Busca o Direct de uma conta, respeitando a pausa da Meta e registrando cota e erros. */
export async function pollAccount(db: SupabaseClient, acc: PollAccountRow, now = new Date()): Promise<PollAccountResult> {
  const account = acc.username ?? acc.ig_user_id;
  const skip = skipReason(acc, now);
  if (skip) return { account, skipped: skip };
  try {
    if (!acc.account_credentials) throw new Error("Conta sem token cadastrado");
    const token = decryptToken(acc.account_credentials.token_encrypted);
    takeLastUsage();
    const { events, cursor } = await pollDirect(acc.ig_user_id, token, pollSince(acc.last_polled_at, now), acc.poll_cursor ?? {});
    const { stored, duplicates } = await storeEvents(db, events, "polling");
    const usage = takeLastUsage();
    await db
      .from("connected_accounts")
      .update({
        last_polled_at: now.toISOString(),
        last_error: null,
        rate_limited_until: null,
        rate_limit_streak: 0,
        poll_cursor: cursor,
        ...(usage ? { meta_usage_pct: Math.min(usage.pct, 1000) } : {}),
      })
      .eq("id", acc.id);
    return { account, stored, duplicates };
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    // Token inválido não se resolve sozinho: marca a conta para reconexão.
    const authFailure = err instanceof GraphError && err.isAuthError;
    // Limite da Meta: para de chamar por um tempo (consulta E envios), sem insistir.
    let until: string | undefined;
    if (err instanceof GraphError && err.isRateLimit) {
      // Pausa crescente (15, 30, 60, 120 min) calculada no banco.
      until = (await markRateLimited(db, acc.id, err)) ?? undefined;
      await db.from("connected_accounts").update({ meta_usage_pct: Math.min(err.usage?.pct ?? 100, 1000) }).eq("id", acc.id);
    } else {
      await db
        .from("connected_accounts")
        .update({ last_error: message.slice(0, 500), ...(authFailure ? { status: "error" } : {}) })
        .eq("id", acc.id);
    }
    console.error(`[direct] ${account}: ${message}`);
    return until ? { account, error: message, rateLimitedUntil: until } : { account, error: message };
  }
}

/** Registra bloqueio da Meta na conta (pausa crescente no banco) e devolve até quando. */
export async function markRateLimited(db: SupabaseClient, accountId: string, err: GraphError): Promise<string | null> {
  const { data, error } = await db.rpc("mark_rate_limited", {
    p_account: accountId,
    p_min_minutes: Math.round(err.usage?.regainMinutes ?? 0),
    p_message: err.message,
  });
  if (error) {
    console.error("[meta] mark_rate_limited:", error.message);
    const fallback = new Date(Date.now() + err.retryAfterMinutes * 60_000).toISOString();
    await db.from("connected_accounts").update({ rate_limited_until: fallback, last_error: err.message.slice(0, 500) }).eq("id", accountId);
    return fallback;
  }
  return data as string | null;
}
