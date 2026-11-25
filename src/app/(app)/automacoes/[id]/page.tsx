import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { AutomationEditor } from "@/components/automation/editor";
import { SimpleAutomationEditor } from "@/components/automation/simple-editor";
import { graphToSimple } from "@/lib/automation/simple";
import { getContext } from "@/lib/workspace";
import { loadDraft } from "@/lib/automation/load";

export const metadata: Metadata = { title: "Editor de automação" };
export const dynamic = "force-dynamic";

export default async function AutomationEditorPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ modo?: string }>;
}) {
  const { id } = await params;
  const { modo } = await searchParams;
  if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(id)) notFound();
  const { supabase, workspace } = await getContext();

  const { data: a } = await supabase
    .from("automations")
    .select("id, name, status, published_version, published_at, draft_updated_at, test_mode, test_usernames")
    .eq("id", id)
    .maybeSingle();
  if (!a) notFound(); // inexistente ou de outro workspace (RLS)

  const [graph, { data: accounts }] = await Promise.all([
    loadDraft(supabase, id),
    supabase.from("connected_accounts").select("id, username").eq("workspace_id", workspace.id).order("created_at"),
  ]);

  const common = {
    id: a.id,
    name: a.name,
    status: a.status,
    publishedVersion: a.published_version,
    publishedAt: a.published_at,
    hasUnpublishedChanges: !a.published_at || new Date(a.draft_updated_at) > new Date(a.published_at),
    accounts: (accounts ?? []).map((x) => ({ id: x.id as string, username: x.username as string | null })),
    testMode: a.test_mode,
    testUsernames: a.test_usernames ?? [],
  };

  // Formato "palavras → resposta → link" abre no modo simples (formulário), a menos que peçam o avançado.
  const simple = modo === "avancado" ? null : graphToSimple(graph);
  if (simple) {
    return (
      <div className="-m-4 lg:-m-8">
        <SimpleAutomationEditor {...common} config={simple} />
      </div>
    );
  }

  return (
    // O editor ocupa a área toda, sem o espaçamento padrão das páginas.
    <div className="-m-4 lg:-m-8">
      <AutomationEditor
        id={a.id}
        name={a.name}
        status={a.status}
        publishedVersion={a.published_version}
        publishedAt={a.published_at}
        hasUnpublishedChanges={common.hasUnpublishedChanges}
        graph={graph}
        accounts={common.accounts}
        testMode={a.test_mode}
        testUsernames={a.test_usernames ?? []}
      />
    </div>
  );
}
