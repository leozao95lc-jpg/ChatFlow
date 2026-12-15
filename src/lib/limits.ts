import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import { checkLimit, type LimitCheck, type LimitKey, type PlanDef } from "@/lib/plans";

/** Quantidade atual de cada item do plano, lida com a sessão do usuário (RLS). */
export async function usageOf(db: SupabaseClient, workspaceId: string, key: LimitKey): Promise<number> {
  if (key === "contas") {
    const { count } = await db
      .from("connected_accounts")
      .select("id", { count: "exact", head: true })
      .eq("workspace_id", workspaceId)
      .eq("status", "active");
    return count ?? 0;
  }
  if (key === "automacoes") {
    const { count } = await db.from("automations").select("id", { count: "exact", head: true }).eq("workspace_id", workspaceId);
    return count ?? 0;
  }
  const { count } = await db.from("workspace_members").select("user_id", { count: "exact", head: true }).eq("workspace_id", workspaceId);
  return count ?? 0;
}

/** Confere o limite antes de criar mais um item. */
export async function ensureRoom(db: SupabaseClient, workspaceId: string, plan: PlanDef, key: LimitKey): Promise<LimitCheck> {
  const used = await usageOf(db, workspaceId, key);
  return checkLimit(plan, key, used);
}
