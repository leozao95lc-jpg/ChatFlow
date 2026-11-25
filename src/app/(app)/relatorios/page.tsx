import type { Metadata } from "next";
import Link from "next/link";
import { Info } from "lucide-react";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { PageHeader } from "@/components/shared/page-header";
import { EmptyState } from "@/components/shared/empty-state";
import { ConversationsChart } from "@/components/dashboard/charts";
import { getContext } from "@/lib/workspace";
import { executionOutcomes, getDashboardMetrics, pct } from "@/lib/metrics";
import { clickRate, loadReports, parsePeriod, REPORT_PERIODS } from "@/lib/reports";
import { FunnelChart, MediaRanking, pctOrDash } from "@/components/reports/report-views";
import { refreshMediaCache } from "@/lib/media-cache";
import { createAdminClient } from "@/lib/supabase/admin";
import { cn, formatNumber } from "@/lib/utils";

export const metadata: Metadata = { title: "Relatórios" };
export const dynamic = "force-dynamic";

export default async function RelatoriosPage({ searchParams }: { searchParams: Promise<{ dias?: string }> }) {
  const { dias } = await searchParams;
  const days = parsePeriod(dias);
  const { supabase, workspace } = await getContext();

  // Imagens/legendas das publicações: no máximo 1 chamada à Meta a cada 6 h.
  const cache = await refreshMediaCache(createAdminClient(), workspace.id).catch(() => ({ refreshed: 0, note: null }));
  const [m, outcomes, r] = await Promise.all([
    getDashboardMetrics(supabase, workspace.id, days),
    executionOutcomes(supabase, workspace.id, days),
    loadReports(supabase, workspace.id, days),
  ]);

  const kpis = [
    { label: "Taxa de resposta", value: pct(m.messagesAnswered, m.messagesReceived), hint: "Enviadas ÷ recebidas" },
    { label: "Sucesso das automações", value: pct(outcomes.completed, outcomes.completed + outcomes.failed), hint: "Concluídas ÷ (concluídas + falhas)" },
    { label: "Taxa de clique", value: pctOrDash(clickRate(r.funnel)), hint: "Quem clicou ÷ links rastreados enviados" },
    { label: "Novos contatos", value: formatNumber(m.newContacts), hint: "Total no período" },
  ];
  const hasMessages = m.byDay.some((d) => d.recebidas || d.respondidas);

  return (
    <>
      <PageHeader
        title="Relatórios"
        description={`Últimos ${days} dias. Cliques contados a partir de 21/11/2026; links enviados antes disso não são rastreados.`}
        actions={
          <div className="flex rounded-lg border p-0.5">
            {REPORT_PERIODS.map((p) => (
              <Link
                key={p}
                href={`/relatorios?dias=${p}`}
                className={cn("rounded-md px-3 py-1 text-xs font-medium", p === days ? "bg-primary text-white" : "text-muted hover:text-foreground")}
              >
                {p} dias
              </Link>
            ))}
          </div>
        }
      />

      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
        {kpis.map((k) => (
          <Card key={k.label}>
            <CardContent>
              <div className="text-xs text-muted">{k.label}</div>
              <div className="mt-2 text-2xl font-semibold tabular-nums tracking-tight">{k.value}</div>
              <div className="mt-1 text-[11px] text-muted">{k.hint}</div>
            </CardContent>
          </Card>
        ))}
      </div>

      <div className="mt-4 grid grid-cols-1 gap-4 xl:grid-cols-[2fr_3fr]">
        <Card>
          <CardHeader>
            <CardTitle>Funil</CardTitle>
            <CardDescription>Do comentário ao clique no link.</CardDescription>
          </CardHeader>
          <CardContent>
            {r.funnel.comments + r.funnel.requests === 0 ? <EmptyState title="Nenhum comentário no período" /> : <FunnelChart f={r.funnel} />}
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle>Por automação</CardTitle>
            <CardDescription>Pedidos que cada automação atendeu.</CardDescription>
          </CardHeader>
          <CardContent>
            {!r.automationRows.length ? (
              <EmptyState title="Nenhuma automação disparou no período" />
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-sm">
                  <thead className="text-left text-xs text-muted">
                    <tr>
                      <th className="pb-2 font-medium">Automação</th>
                      <th className="pb-2 text-right font-medium">Pedidos</th>
                      <th className="pb-2 text-right font-medium">Enviados</th>
                      <th className="pb-2 text-right font-medium">Clicaram</th>
                      <th className="pb-2 text-right font-medium">Falhas</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y">
                    {r.automationRows.map((a) => (
                      <tr key={a.id}>
                        <td className="py-2 pr-3">
                          <Link href={`/automacoes/${a.id}/execucoes`} className="hover:text-primary hover:underline">{a.name}</Link>
                        </td>
                        <td className="py-2 text-right tabular-nums">{formatNumber(a.requests)}</td>
                        <td className="py-2 text-right tabular-nums">{formatNumber(a.sent)}</td>
                        <td className="py-2 text-right tabular-nums">
                          {formatNumber(a.clicked)} <span className="text-xs text-muted">({pctOrDash(clickRate(a))})</span>
                        </td>
                        <td className={cn("py-2 text-right tabular-nums", a.failed && "text-danger")}>{formatNumber(a.failed)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </CardContent>
        </Card>
      </div>

      <Card className="mt-4">
        <CardHeader>
          <CardTitle>Por publicação</CardTitle>
          <CardDescription>Quais posts e reels geram mais pedidos. Ordenado por pedidos.</CardDescription>
        </CardHeader>
        <CardContent>
          {cache.note && (
            <p className="mb-3 flex items-center gap-1.5 text-xs text-warning">
              <Info className="size-3.5" /> {cache.note}
            </p>
          )}
          <MediaRanking rows={r.mediaRows} />
        </CardContent>
      </Card>

      <Card className="mt-4">
        <CardHeader>
          <CardTitle>Volume de mensagens</CardTitle>
          <CardDescription>Recebidas × enviadas, por dia</CardDescription>
        </CardHeader>
        <CardContent>
          {hasMessages ? <ConversationsChart data={m.byDay} /> : <EmptyState title="Nenhuma mensagem no período" />}
        </CardContent>
      </Card>
    </>
  );
}
