import type { Metadata } from "next";
import Link from "next/link";
import { CircleCheck, CircleX, TriangleAlert } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { AutoRefresh } from "@/components/shared/auto-refresh";
import { EmptyState } from "@/components/shared/empty-state";
import { PageHeader } from "@/components/shared/page-header";
import { overallLevel, type HealthLevel } from "@/lib/health";
import { loadHealth } from "@/lib/health-data";
import { getContext } from "@/lib/workspace";
import { formatDateTime } from "@/lib/utils";

export const metadata: Metadata = { title: "Saúde do sistema" };
export const dynamic = "force-dynamic";

const LEVEL: Record<HealthLevel, { label: string; variant: "success" | "warning" | "danger"; icon: typeof CircleCheck; color: string }> = {
  ok: { label: "Tudo funcionando", variant: "success", icon: CircleCheck, color: "text-success" },
  warning: { label: "Atenção", variant: "warning", icon: TriangleAlert, color: "text-warning" },
  danger: { label: "Problema", variant: "danger", icon: CircleX, color: "text-danger" },
};


export default async function SaudePage() {
  const { supabase, workspace } = await getContext();
  const nowIso = new Date().toISOString();
  const { checks, stillPaused, executions, events, lastWebhookAt } = await loadHealth(supabase, workspace.id);
  const overall = LEVEL[overallLevel(checks)];

  return (
    <>
      <AutoRefresh seconds={30} />
      <PageHeader
        title="Saúde do sistema"
        description={`Se o robô está recebendo, processando e enviando. Atualiza a cada 30 s · ${formatDateTime(nowIso)}`}
        actions={<Badge variant={overall.variant}><overall.icon className="size-3" /> {overall.label}</Badge>}
      />

      <div className="grid grid-cols-1 gap-4 xl:grid-cols-2">
        <Card className="xl:col-span-2">
          <CardHeader>
            <CardTitle>Verificações</CardTitle>
            <CardDescription>
              Último comentário recebido por webhook:{" "}
              {lastWebhookAt ? formatDateTime(lastWebhookAt) : "nenhum ainda"} (comentários são
              esporádicos: ficar horas sem nenhum não indica problema).
            </CardDescription>
          </CardHeader>
          <CardContent>
            <ul className="divide-y">
              {checks.map((c) => {
                const l = LEVEL[c.level];
                return (
                  <li key={c.id} className="flex items-start gap-3 py-2.5 text-sm first:pt-0 last:pb-0">
                    <l.icon className={`mt-0.5 size-4 shrink-0 ${l.color}`} />
                    <div className="min-w-0">
                      <p className="font-medium">{c.label}</p>
                      <p className="break-words text-xs text-muted">{c.detail}</p>
                    </div>
                  </li>
                );
              })}
            </ul>
            {!!stillPaused?.length && (
              <p className="mt-3 text-xs text-muted">
                Pausadas por falhas:{" "}
                {stillPaused.map((a, i) => (
                  <span key={a.id}>
                    {i > 0 && ", "}
                    <Link href={`/automacoes/${a.id}/execucoes`} className="text-accent hover:underline">{a.name}</Link>
                  </span>
                ))}
              </p>
            )}
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle>Execuções com falha (24 h)</CardTitle>
            <CardDescription>As 10 mais recentes. O motivo vem da Meta ou do motor.</CardDescription>
          </CardHeader>
          <CardContent>
            {!executions.length ? (
              <EmptyState title="Nenhuma falha" />
            ) : (
              <ul className="divide-y">
                {executions.map((e) => (
                  <li key={e.id} className="py-2.5 text-sm first:pt-0 last:pb-0">
                    <div className="flex items-center justify-between gap-2">
                      <Link href={`/automacoes/${e.automation_id}/execucoes`} className="truncate font-medium text-accent hover:underline">
                        {e.automations?.name ?? "Automação"}
                      </Link>
                      <span className="shrink-0 text-xs tabular-nums text-muted">{formatDateTime(e.started_at)}</span>
                    </div>
                    <p className="text-xs text-muted">
                      {e.contacts?.username ? `@${e.contacts.username} · ` : ""}
                      {e.error ?? "sem detalhe"}
                    </p>
                  </li>
                ))}
              </ul>
            )}
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle>Eventos com falha (24 h)</CardTitle>
            <CardDescription>Mensagens ou comentários que chegaram mas não puderam ser registrados.</CardDescription>
          </CardHeader>
          <CardContent>
            {!events.length ? (
              <EmptyState title="Nenhuma falha" />
            ) : (
              <ul className="divide-y">
                {events.map((e) => (
                  <li key={e.id} className="py-2.5 text-sm first:pt-0 last:pb-0">
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-medium">{e.kind} · {e.source === "webhook" ? "webhook" : "consulta"}</span>
                      <span className="shrink-0 text-xs tabular-nums text-muted">{formatDateTime(e.received_at)}</span>
                    </div>
                    <p className="break-words text-xs text-muted">{e.error ?? "sem detalhe"}</p>
                  </li>
                ))}
              </ul>
            )}
          </CardContent>
        </Card>
      </div>
    </>
  );
}
