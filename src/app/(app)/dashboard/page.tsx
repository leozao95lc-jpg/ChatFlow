import type { Metadata } from "next";
import { MessageSquare, TriangleAlert, Reply, UserPlus, Users, Workflow, Zap, type LucideIcon } from "lucide-react";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { PageHeader } from "@/components/shared/page-header";
import { EmptyState } from "@/components/shared/empty-state";
import { AutomationsChart, ConversationsChart } from "@/components/dashboard/charts";
import { getContext } from "@/lib/workspace";
import { describeAudit, executionOutcomes, getDashboardMetrics, pct } from "@/lib/metrics";
import { formatDateTime, formatNumber } from "@/lib/utils";

export const metadata: Metadata = { title: "Dashboard" };
export const dynamic = "force-dynamic";

export default async function DashboardPage() {
  const { supabase, workspace } = await getContext();
  const [m, outcomes, { data: activity }] = await Promise.all([
    getDashboardMetrics(supabase, workspace.id, 7),
    executionOutcomes(supabase, workspace.id, 7),
    supabase
      .from("audit_logs")
      .select("id, action, entity, metadata, created_at")
      .eq("workspace_id", workspace.id)
      .order("created_at", { ascending: false })
      .limit(6),
  ]);

  const stats: { label: string; value: string; hint: string; icon: LucideIcon }[] = [
    { label: "Total de contatos", value: formatNumber(m.totalContacts), hint: "Base acumulada", icon: Users },
    { label: "Novos contatos", value: formatNumber(m.newContacts), hint: "Últimos 7 dias", icon: UserPlus },
    { label: "Mensagens recebidas", value: formatNumber(m.messagesReceived), hint: "Últimos 7 dias", icon: MessageSquare },
    {
      label: "Mensagens enviadas",
      value: formatNumber(m.messagesAnswered),
      hint: m.messagesReceived ? `Últimos 7 dias · ${pct(m.messagesAnswered, m.messagesReceived)} das recebidas` : "Últimos 7 dias",
      icon: Reply,
    },
    {
      label: "Automações ativas",
      value: formatNumber(m.activeAutomations),
      hint: `de ${formatNumber(m.totalAutomations)} criadas`,
      icon: Workflow,
    },
    { label: "Execuções de automações", value: formatNumber(m.automationExecutions), hint: "Últimos 7 dias", icon: Zap },
    { label: "Execuções com falha", value: formatNumber(outcomes.failed), hint: "Últimos 7 dias · detalhes em Saúde do sistema", icon: TriangleAlert },
  ];

  const hasMessages = m.byDay.some((d) => d.recebidas || d.respondidas);

  return (
    <>
      <PageHeader title="Dashboard" description={`Visão geral de ${workspace.name} nos últimos 7 dias.`} />

      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
        {stats.map(({ label, value, hint, icon: Icon }) => (
          <Card key={label}>
            <CardContent>
              <div className="flex items-center justify-between">
                <span className="text-xs text-muted">{label}</span>
                <span className="flex size-8 items-center justify-center rounded-lg bg-primary/15">
                  <Icon className="size-4 text-primary" />
                </span>
              </div>
              <div className="mt-3 text-2xl font-semibold tabular-nums tracking-tight">{value}</div>
              <div className="mt-1 text-[11px] text-muted">{hint}</div>
            </CardContent>
          </Card>
        ))}
      </div>

      <div className="mt-4 grid grid-cols-1 gap-4 xl:grid-cols-5">
        <Card className="xl:col-span-3">
          <CardHeader>
            <CardTitle>Conversas por período</CardTitle>
            <CardDescription>Mensagens recebidas × enviadas, por dia</CardDescription>
          </CardHeader>
          <CardContent>
            {hasMessages ? (
              <ConversationsChart data={m.byDay} />
            ) : (
              <EmptyState title="Nenhuma mensagem no período">
                As mensagens passam a ser registradas quando o processamento dos eventos entrar (Fase 3).
              </EmptyState>
            )}
          </CardContent>
        </Card>

        <Card className="xl:col-span-2">
          <CardHeader>
            <CardTitle>Desempenho das automações</CardTitle>
            <CardDescription>Execuções por fluxo</CardDescription>
          </CardHeader>
          <CardContent>
            {m.byAutomation.length ? (
              <AutomationsChart data={m.byAutomation} />
            ) : (
              <EmptyState title="Nenhuma execução no período">
                Automações são criadas na Fase 4 e executadas a partir da Fase 5.
              </EmptyState>
            )}
          </CardContent>
        </Card>
      </div>

      <Card className="mt-4">
        <CardHeader>
          <CardTitle>Últimas atividades</CardTitle>
          <CardDescription>Alterações em contas, automações, equipe e exclusões de dados</CardDescription>
        </CardHeader>
        <CardContent>
          {activity?.length ? (
            <ul className="divide-y">
              {activity.map((a) => (
                <li key={a.id} className="flex items-center justify-between gap-4 py-2.5 text-sm first:pt-0 last:pb-0">
                  <span>{describeAudit(a)}</span>
                  <span className="shrink-0 text-xs text-muted tabular-nums">{formatDateTime(a.created_at)}</span>
                </li>
              ))}
            </ul>
          ) : (
            <EmptyState title="Nenhuma atividade registrada ainda" />
          )}
        </CardContent>
      </Card>
    </>
  );
}
