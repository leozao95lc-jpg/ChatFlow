import type { SupabaseClient } from "@supabase/supabase-js";
import { evaluateHealth } from "@/lib/health";
import { directAutoPoll } from "@/lib/meta/poll-account";

export type FailedExecution = {
  id: string;
  automation_id: string;
  error: string | null;
  started_at: string;
  automations: { name: string } | null;
  contacts: { username: string | null } | null;
};
export type FailedEvent = { id: string; kind: string; source: string; error: string | null; received_at: string };

/**
 * Lê os dados operacionais de UM espaço de trabalho e avalia a saúde.
 * Usado pela tela (cliente do usuário, com RLS) e pelo alerta (chave de serviço).
 */
export async function loadHealth(supabase: SupabaseClient, ws: string) {
  const minus = (ms: number) => new Date(Date.now() - ms).toISOString();
  const head = { count: "exact" as const, head: true };

  const [accounts, stuck, overdue, failedEvCount, failedExCount, failedEx, failedEv, pausedLogs, lastWebhook] = await Promise.all([
    supabase.from("connected_accounts").select("username, ig_user_id, status, last_polled_at, last_error, rate_limited_until, meta_usage_pct").eq("workspace_id", ws).order("created_at"),
    supabase.from("webhook_events").select("id", head).eq("workspace_id", ws).eq("status", "received").lt("received_at", minus(5 * 60_000)),
    supabase.from("automation_executions").select("id", head).eq("workspace_id", ws).eq("status", "waiting").lt("resume_at", minus(5 * 60_000)),
    supabase.from("webhook_events").select("id", head).eq("workspace_id", ws).eq("status", "failed").gte("received_at", minus(86_400_000)),
    supabase.from("automation_executions").select("id", head).eq("workspace_id", ws).eq("status", "failed").gte("started_at", minus(86_400_000)),
    supabase
      .from("automation_executions")
      .select("id, automation_id, error, started_at, automations(name), contacts(username)")
      .eq("workspace_id", ws)
      .eq("status", "failed")
      .gte("started_at", minus(86_400_000))
      .order("started_at", { ascending: false })
      .limit(10),
    supabase
      .from("webhook_events")
      .select("id, kind, source, error, received_at")
      .eq("workspace_id", ws)
      .eq("status", "failed")
      .gte("received_at", minus(86_400_000))
      .order("received_at", { ascending: false })
      .limit(10),
    supabase
      .from("audit_logs")
      .select("entity_id")
      .eq("workspace_id", ws)
      .eq("entity", "automations")
      .not("metadata->>motivo", "is", null)
      .gte("created_at", minus(30 * 86_400_000)),
    supabase.from("webhook_events").select("received_at").eq("workspace_id", ws).eq("source", "webhook").order("received_at", { ascending: false }).limit(1).maybeSingle(),
  ]);

  const firstError = [accounts, stuck, overdue, failedEvCount, failedExCount, failedEx, failedEv, pausedLogs, lastWebhook].find((r) => r.error)?.error;
  if (firstError) throw new Error(`Falha ao ler a saúde do sistema: ${firstError.message}`);

  // Pausadas pelo disjuntor e que continuam pausadas (reativar tira o alerta).
  const pausedIds = [...new Set((pausedLogs.data ?? []).map((r) => r.entity_id as string))];
  const { data: stillPaused } = pausedIds.length
    ? await supabase.from("automations").select("id, name").in("id", pausedIds).eq("status", "paused")
    : { data: [] as { id: string; name: string }[] };

  const checks = evaluateHealth({
    autoPoll: directAutoPoll(),
    accounts: (accounts.data ?? []).map((a) => ({
      username: (a.username as string | null) ?? (a.ig_user_id as string),
      status: a.status as "active" | "error" | "revoked",
      lastPolledAt: a.last_polled_at as string | null,
      lastError: a.last_error as string | null,
      rateLimitedUntil: a.rate_limited_until as string | null,
      usagePct: a.meta_usage_pct as number | null,
    })),
    stuckEvents: stuck.count ?? 0,
    overdueExecutions: overdue.count ?? 0,
    failedEvents24h: failedEvCount.count ?? 0,
    failedExecutions24h: failedExCount.count ?? 0,
    autoPaused: stillPaused?.length ?? 0,
  });
  return {
    checks,
    stillPaused: stillPaused ?? [],
    executions: (failedEx.data ?? []) as unknown as FailedExecution[],
    events: (failedEv.data ?? []) as FailedEvent[],
    lastWebhookAt: (lastWebhook.data?.received_at as string | undefined) ?? null,
  };
}
