import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import { APP_TIMEZONE } from "@/lib/env";

export type DashboardMetrics = {
  totalContacts: number;
  newContacts: number;
  messagesReceived: number;
  messagesAnswered: number;
  aiMessages: number;
  activeAutomations: number;
  totalAutomations: number;
  automationExecutions: number;
  byDay: { dia: string; recebidas: number; respondidas: number }[];
  byAutomation: { nome: string; execucoes: number }[];
};

type Raw = {
  total_contacts: number;
  new_contacts: number;
  messages_received: number;
  messages_answered: number;
  ai_messages: number;
  active_automations: number;
  total_automations: number;
  automation_executions: number;
  by_day: { day: string; received: number; answered: number }[];
  by_automation: { name: string; executions: number }[];
};

/** Indicadores calculados no banco (função dashboard_metrics, sob RLS). */
export async function getDashboardMetrics(db: SupabaseClient, workspaceId: string, days = 7): Promise<DashboardMetrics> {
  const { data, error } = await db.rpc("dashboard_metrics", { ws: workspaceId, days, tz: APP_TIMEZONE });
  if (error) throw new Error(`Falha ao carregar indicadores: ${error.message}`);
  const r = data as Raw;
  return {
    totalContacts: r.total_contacts,
    newContacts: r.new_contacts,
    messagesReceived: r.messages_received,
    messagesAnswered: r.messages_answered,
    aiMessages: r.ai_messages,
    activeAutomations: r.active_automations,
    totalAutomations: r.total_automations,
    automationExecutions: r.automation_executions,
    byDay: r.by_day.map((d) => ({
      dia: `${d.day.slice(8, 10)}/${d.day.slice(5, 7)}`,
      recebidas: d.received,
      respondidas: d.answered,
    })),
    byAutomation: r.by_automation.map((a) => ({
      nome: a.name.length > 20 ? `${a.name.slice(0, 19)}…` : a.name,
      execucoes: a.executions,
    })),
  };
}

/** Percentual em pt-BR; "—" quando não há base para calcular (evita 0/0). */
export function pct(part: number, whole: number): string {
  if (!whole) return "—";
  return `${((part / whole) * 100).toFixed(1).replace(".", ",")}%`;
}

const ACTIONS: Record<string, string> = { insert: "criou", update: "alterou", delete: "removeu" };
const ENTITIES: Record<string, string> = {
  connected_accounts: "conta conectada",
  automations: "automação",
  workspace_members: "membro da equipe",
  contact_data: "dados de um contato (LGPD)",
};

export function describeAudit(row: { action: string; entity: string; metadata: Record<string, unknown> | null }) {
  const who = ACTIONS[row.action] ?? row.action;
  const what = ENTITIES[row.entity] ?? row.entity;
  const fields = row.action === "update" && row.metadata ? Object.keys(row.metadata) : [];
  return `${who[0].toUpperCase()}${who.slice(1)} ${what}${fields.length ? ` (${fields.join(", ")})` : ""}`;
}

/** Execuções concluídas e com falha no período (contagem direta, sem trazer linhas). */
export async function executionOutcomes(db: SupabaseClient, workspaceId: string, days: number) {
  const since = new Date(Date.now() - days * 86_400_000).toISOString();
  const count = async (status: string) => {
    const { count: n, error } = await db
      .from("automation_executions")
      .select("id", { count: "exact", head: true })
      .eq("workspace_id", workspaceId)
      .eq("status", status)
      .gte("started_at", since);
    if (error) throw new Error(`Falha ao contar execuções: ${error.message}`);
    return n ?? 0;
  };
  const [completed, failed] = await Promise.all([count("completed"), count("failed")]);
  return { completed, failed };
}
