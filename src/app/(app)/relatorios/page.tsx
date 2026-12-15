import type { Metadata } from "next";
import Link from "next/link";
import { CircleCheck, Info, MessageCircle, MousePointerClick, type LucideIcon } from "lucide-react";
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

/** Indicador em cartão: número grande, ícone discreto e uma linha de contexto. */
function Kpi({ label, value, hint, icon: Icon }: { label: string; value: string; hint: string; icon: LucideIcon }) {
  return (
    <div className="group rounded-2xl border bg-surface p-5 transition-colors hover:border-primary/40">
      <div className="flex items-start justify-between gap-3">
        <span className="text-xs font-medium text-muted">{label}</span>
        <span className="flex size-8 shrink-0 items-center justify-center rounded-lg bg-surface-2 transition-colors group-hover:bg-primary/15">
          <Icon className="size-4 text-accent group-hover:text-primary" />
        </span>
      </div>
      <div className="mt-4 text-3xl font-semibold tabular-nums tracking-tight">{value}</div>
      <div className="mt-1 text-xs text-muted">{hint}</div>
    </div>
  );
}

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

  // Destaque comercial: de cada comentário, quantos viraram clique no link.
  const conversion = r.funnel.comments ? r.funnel.clicked / r.funnel.comments : null;
  const per100 = conversion === null ? null : Math.round(conversion * 100);
  const success = pct(outcomes.completed, outcomes.completed + outcomes.failed);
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

      <div className="grid grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-4">
        {/* Destaque: ocupa duas colunas e mostra a conversão em linguagem de negócio */}
        <div className="relative overflow-hidden rounded-2xl border border-primary/30 bg-gradient-to-br from-primary/25 via-surface to-accent/10 p-6 md:col-span-2">
          <div aria-hidden className="pointer-events-none absolute -right-16 -top-16 size-56 rounded-full bg-primary/25 blur-3xl" />
          <div className="relative flex h-full flex-col justify-between gap-6">
            <div className="flex items-center gap-2 text-xs font-medium text-primary">
              <MousePointerClick className="size-4" />
              Comentário que virou clique
            </div>
            <div>
              <div className="flex items-baseline gap-2">
                <span className="text-5xl font-semibold tabular-nums tracking-tight">{pctOrDash(conversion)}</span>
              </div>
              <p className="mt-3 max-w-md text-sm text-muted">
                {per100 === null ? (
                  "Ainda não há comentários no período para medir."
                ) : (
                  <>
                    De cada 100 pessoas que comentaram, <strong className="text-foreground">{per100}</strong> clicaram no seu link
                    automático. Ele é enviado no Direct logo após o comentário.
                  </>
                )}
              </p>
            </div>
          </div>
        </div>

        <Kpi label="Pedidos recebidos" value={formatNumber(r.funnel.requests)} hint="Comentários com a palavra-chave" icon={MessageCircle} />
        <Kpi label="Automações com sucesso" value={success} hint="Concluídas ÷ (concluídas + falhas)" icon={CircleCheck} />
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
