import type { Metadata } from "next";
import Link from "next/link";
import { Plus, Workflow } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { PageHeader } from "@/components/shared/page-header";
import { EmptyState } from "@/components/shared/empty-state";
import { AutomationRowActions } from "@/components/automation/list-actions";
import { getContext } from "@/lib/workspace";
import { TEMPLATES } from "@/lib/automation/templates";
import { createAutomation } from "./actions";
import { formatDateTime, formatNumber } from "@/lib/utils";

export const metadata: Metadata = { title: "Automações" };
export const dynamic = "force-dynamic";

const STATUS = {
  active: { label: "Ativa", variant: "success" },
  paused: { label: "Pausada", variant: "warning" },
  draft: { label: "Rascunho", variant: "neutral" },
} as const;
const TRIGGER: Record<string, string> = { comment: "Comentário", direct: "Mensagem no Direct" };

type Row = {
  id: string;
  name: string;
  status: keyof typeof STATUS;
  trigger_type: string;
  published_version: number | null;
  published_at: string | null;
  draft_updated_at: string;
  test_mode: boolean;
  automation_executions: { count: number }[];
};

export default async function AutomacoesPage() {
  const { supabase, workspace } = await getContext();
  const { data } = await supabase
    .from("automations")
    .select("id, name, status, trigger_type, published_version, published_at, draft_updated_at, test_mode, automation_executions(count)")
    .eq("workspace_id", workspace.id)
    .order("draft_updated_at", { ascending: false });
  const rows = (data ?? []) as unknown as Row[];

  const createButtons = (
    <>
      <form action={createAutomation.bind(null, "comment_link")}>
        <Button type="submit" title={TEMPLATES.comment_link.description}>
          <Plus /> Nova automação
        </Button>
      </form>
      <form action={createAutomation.bind(null, "blank")}>
        <Button type="submit" variant="secondary" title="Desenho do fluxo com todos os blocos (para casos fora do comentário → link)">
          <Workflow /> Fluxo avançado
        </Button>
      </form>
    </>
  );

  return (
    <>
      <PageHeader title="Automações" description="Fluxos que respondem comentários e conversas no Direct." actions={createButtons} />

      <div className="mb-6 rounded-xl border border-warning/30 bg-warning/10 p-4 text-sm">
        <span className="font-medium">Automações ativas respondem de verdade.</span>{" "}
        <span className="text-muted">
          Toda automação nova começa em <strong className="text-foreground">modo de teste</strong>: só responde às contas que você listar no
          editor. Comentários são respondidos na hora; mensagens do Direct, na próxima consulta (cerca de 1 minuto depois de publicado na
          Vercel; até lá, quando você roda <code className="font-mono text-xs">npm run meta consultar</code>).
        </span>
      </div>

      {rows.length === 0 ? (
        <EmptyState title="Nenhuma automação ainda">Comece pelo modelo “comentário → link” ou crie do zero.</EmptyState>
      ) : (
        <Card className="overflow-x-auto">
          <table className="w-full min-w-[720px] text-sm">
            <thead>
              <tr className="border-b text-left text-xs text-muted">
                <th className="px-5 py-3 font-medium">Nome</th>
                <th className="px-5 py-3 font-medium">Gatilho</th>
                <th className="px-5 py-3 font-medium">Status</th>
                <th className="px-5 py-3 text-right font-medium">Execuções</th>
                <th className="px-5 py-3 text-right font-medium">Editada</th>
                <th className="px-5 py-3" />
              </tr>
            </thead>
            <tbody className="divide-y">
              {rows.map((a) => {
                const unpublished = a.published_version != null && a.published_at && new Date(a.draft_updated_at) > new Date(a.published_at);
                return (
                  <tr key={a.id} className="transition-colors hover:bg-surface-2">
                    <td className="px-5 py-3">
                      <Link href={`/automacoes/${a.id}`} className="font-medium hover:underline">{a.name}</Link>
                      {unpublished && <div className="text-[11px] text-warning">Alterações não publicadas</div>}
                    </td>
                    <td className="px-5 py-3 text-muted">{TRIGGER[a.trigger_type] ?? a.trigger_type}</td>
                    <td className="px-5 py-3">
                      <Badge variant={STATUS[a.status].variant}>{STATUS[a.status].label}</Badge>
                      {a.published_version && <span className="ml-1.5 text-[11px] text-muted">v{a.published_version}</span>}
                      {a.test_mode && <Badge variant="warning" className="ml-1.5">Teste</Badge>}
                    </td>
                    <td className="px-5 py-3 text-right tabular-nums">{formatNumber(a.automation_executions?.[0]?.count ?? 0)}</td>
                    <td className="px-5 py-3 text-right text-muted tabular-nums">{formatDateTime(a.draft_updated_at)}</td>
                    <td className="px-3 py-2">
                      <AutomationRowActions id={a.id} name={a.name} status={a.status} published={a.published_version != null} />
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </Card>
      )}
    </>
  );
}
