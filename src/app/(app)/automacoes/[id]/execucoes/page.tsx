import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { ArrowLeft } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Card } from "@/components/ui/card";
import { PageHeader } from "@/components/shared/page-header";
import { EmptyState } from "@/components/shared/empty-state";
import { AutoRefresh } from "@/components/shared/auto-refresh";
import { getContext } from "@/lib/workspace";
import { contactDisplay } from "@/lib/labels";
import { NODE_META, isNodeType } from "@/lib/automation/types";
import { cn, formatDateTime } from "@/lib/utils";

export const metadata: Metadata = { title: "Execuções" };
export const dynamic = "force-dynamic";

const STATUS: Record<string, { label: string; variant: "success" | "danger" | "warning" | "neutral" | "accent" }> = {
  completed: { label: "Concluída", variant: "success" },
  failed: { label: "Falhou", variant: "danger" },
  waiting: { label: "Aguardando", variant: "accent" },
  running: { label: "Rodando", variant: "accent" },
  queued: { label: "Na fila", variant: "neutral" },
  skipped: { label: "Ignorada", variant: "warning" },
};
const STEP_COLOR: Record<string, string> = { ok: "bg-success", failed: "bg-danger", skipped: "bg-warning", waiting: "bg-accent" };

type Row = {
  id: string;
  status: string;
  error: string | null;
  automation_version: number;
  started_at: string;
  finished_at: string | null;
  resume_at: string | null;
  contacts: { username: string | null; name: string | null; ig_scoped_id: string; id: string } | null;
  automation_execution_steps: { id: number; node_type: string | null; status: string; detail: string; created_at: string }[];
};

export default async function ExecucoesPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(id)) notFound();
  const { supabase } = await getContext();
  const { data: a } = await supabase.from("automations").select("id, name").eq("id", id).maybeSingle();
  if (!a) notFound();

  const { data } = await supabase
    .from("automation_executions")
    .select(
      "id, status, error, automation_version, started_at, finished_at, resume_at, contacts(id, username, name, ig_scoped_id), automation_execution_steps(id, node_type, status, detail, created_at)",
    )
    .eq("automation_id", id)
    .order("started_at", { ascending: false })
    .order("id", { referencedTable: "automation_execution_steps", ascending: true })
    .limit(100);
  const rows = (data ?? []) as unknown as Row[];

  return (
    <>
      <AutoRefresh seconds={10} />
      <Link href={`/automacoes/${id}`} className="mb-3 inline-flex items-center gap-1.5 text-xs text-muted hover:text-foreground">
        <ArrowLeft className="size-3.5" /> Voltar ao editor
      </Link>
      <PageHeader title="Execuções" description={`${a.name} · últimas 100, da mais recente para a mais antiga`} />

      {rows.length === 0 ? (
        <EmptyState title="Nenhuma execução ainda">As execuções aparecem quando alguém acionar o gatilho com a automação ativa.</EmptyState>
      ) : (
        <Card className="divide-y">
          {rows.map((r) => (
            <details key={r.id} className="group">
              <summary className="flex cursor-pointer list-none flex-wrap items-center gap-3 px-5 py-3 hover:bg-surface-2">
                <Badge variant={STATUS[r.status]?.variant ?? "neutral"}>{STATUS[r.status]?.label ?? r.status}</Badge>
                {r.contacts ? (
                  <Link href={`/contatos/${r.contacts.id}`} className="text-sm font-medium hover:underline">{contactDisplay(r.contacts)}</Link>
                ) : (
                  <span className="text-sm text-muted">Contato removido</span>
                )}
                <span className="min-w-0 flex-1 truncate text-xs text-muted">
                  {r.error ?? (r.status === "waiting" && r.resume_at ? `Retoma até ${formatDateTime(r.resume_at)}` : r.automation_execution_steps.at(-1)?.detail ?? "")}
                </span>
                <span className="text-[11px] text-muted">v{r.automation_version}</span>
                <span className="text-xs text-muted tabular-nums">{formatDateTime(r.started_at)}</span>
              </summary>
              <ol className="space-y-1.5 bg-surface-2/40 px-5 py-3">
                {r.automation_execution_steps.length === 0 && <li className="text-xs text-muted">Sem passos registrados.</li>}
                {r.automation_execution_steps.map((s) => (
                  <li key={s.id} className="flex items-start gap-2 text-xs">
                    <span className={cn("mt-1.5 size-1.5 shrink-0 rounded-full", STEP_COLOR[s.status] ?? "bg-muted")} />
                    <span className="w-36 shrink-0 text-muted">{s.node_type && isNodeType(s.node_type) ? NODE_META[s.node_type].label : "—"}</span>
                    <span className="min-w-0 flex-1 whitespace-pre-wrap break-words">{s.detail}</span>
                    <span className="shrink-0 text-muted tabular-nums">{formatDateTime(s.created_at)}</span>
                  </li>
                ))}
              </ol>
            </details>
          ))}
        </Card>
      )}
    </>
  );
}
