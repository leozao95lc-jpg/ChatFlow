import type { Metadata } from "next";
import Link from "next/link";
import { Search } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Input, Select } from "@/components/ui/input";
import { PageHeader } from "@/components/shared/page-header";
import { EmptyState } from "@/components/shared/empty-state";
import { getContext } from "@/lib/workspace";
import {
  CONTACT_SOURCE,
  CONTACT_STATUS,
  contactDisplay,
  isContactSource,
  isContactStatus,
  type ContactSource,
  type ContactStatus,
} from "@/lib/labels";
import { formatDate, formatDateTime, formatNumber } from "@/lib/utils";

export const metadata: Metadata = { title: "Contatos" };
export const dynamic = "force-dynamic";

const PAGE_SIZE = 50;
const cleanSearch = (q: string) => q.replace(/[%,()*\\]/g, " ").trim().slice(0, 60);
const isUuid = (v?: string) => !!v && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(v);

type Row = {
  id: string;
  username: string | null;
  name: string | null;
  ig_scoped_id: string;
  source: ContactSource;
  status: ContactStatus;
  first_seen_at: string;
  last_interaction_at: string | null;
  contact_tags: { tags: { id: string; name: string } }[];
};

export default async function ContatosPage({
  searchParams,
}: {
  searchParams: Promise<{ q?: string; status?: string; source?: string; tag?: string; page?: string; excluido?: string }>;
}) {
  const sp = await searchParams;
  const q = cleanSearch(sp.q ?? "");
  const status = isContactStatus(sp.status) ? sp.status : null;
  const source = isContactSource(sp.source) ? sp.source : null;
  const tag = isUuid(sp.tag) ? sp.tag! : null;
  const page = Math.max(1, Math.min(1000, Number.parseInt(sp.page ?? "1", 10) || 1));

  const { supabase, workspace } = await getContext();

  // Filtro por etiqueta usa uma segunda junção obrigatória (!inner), separada da que
  // lista as etiquetas, para a coluna continuar mostrando todas as etiquetas do contato.
  let query = supabase
    .from("contacts")
    .select(
      `id, username, name, ig_scoped_id, source, status, first_seen_at, last_interaction_at,
       contact_tags(tags(id, name))${tag ? ", tag_filter:contact_tags!inner(tag_id)" : ""}`,
      { count: "exact" },
    )
    .eq("workspace_id", workspace.id)
    .order("last_interaction_at", { ascending: false, nullsFirst: false })
    .order("created_at", { ascending: false })
    .range((page - 1) * PAGE_SIZE, page * PAGE_SIZE - 1);
  if (q) query = query.or(`username.ilike.%${q}%,name.ilike.%${q}%`);
  if (status) query = query.eq("status", status);
  if (source) query = query.eq("source", source);
  if (tag) query = query.eq("tag_filter.tag_id", tag);

  const [{ data, count, error }, { data: tags }] = await Promise.all([
    query,
    supabase.from("tags").select("id, name").eq("workspace_id", workspace.id).order("name"),
  ]);
  if (error) throw new Error(`Falha ao carregar contatos: ${error.message}`);
  const rows = (data ?? []) as unknown as Row[];
  const total = count ?? 0;
  const pages = Math.max(1, Math.ceil(total / PAGE_SIZE));
  const filtered = Boolean(q || status || source || tag);

  const pageLink = (p: number) => {
    const u = new URLSearchParams();
    if (q) u.set("q", q);
    if (status) u.set("status", status);
    if (source) u.set("source", source);
    if (tag) u.set("tag", tag);
    if (p > 1) u.set("page", String(p));
    const s = u.toString();
    return `/contatos${s ? `?${s}` : ""}`;
  };

  return (
    <>
      <PageHeader title="Contatos / CRM" description="Todas as pessoas que comentaram ou escreveram para as contas conectadas." />
      {sp.excluido === "1" && (
        <p className="mb-4 rounded-lg border border-success/30 bg-success/10 px-3 py-2 text-sm">
          Dados do contato excluídos definitivamente. A exclusão ficou registrada na auditoria, sem dados pessoais.
        </p>
      )}

      <form action="/contatos" className="mb-4 flex flex-col gap-3 lg:flex-row">
        <div className="relative flex-1">
          <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted" />
          <Input name="q" defaultValue={q} placeholder="Buscar por @usuário ou nome" className="pl-9" />
        </div>
        <Select name="status" defaultValue={status ?? ""} className="lg:w-44" aria-label="Status">
          <option value="">Todos os status</option>
          {Object.entries(CONTACT_STATUS).map(([k, v]) => (
            <option key={k} value={k}>{v.label}</option>
          ))}
        </Select>
        <Select name="source" defaultValue={source ?? ""} className="lg:w-40" aria-label="Origem">
          <option value="">Todas as origens</option>
          {Object.entries(CONTACT_SOURCE).map(([k, v]) => (
            <option key={k} value={k}>{v}</option>
          ))}
        </Select>
        <Select name="tag" defaultValue={tag ?? ""} className="lg:w-40" aria-label="Etiqueta">
          <option value="">Todas as etiquetas</option>
          {(tags ?? []).map((t) => (
            <option key={t.id} value={t.id}>{t.name}</option>
          ))}
        </Select>
        <div className="flex gap-2">
          <Button type="submit">Filtrar</Button>
          {filtered && (
            <Link href="/contatos" className="inline-flex h-9 items-center rounded-lg px-3 text-sm text-muted hover:bg-surface-2">
              Limpar
            </Link>
          )}
        </div>
      </form>

      {rows.length === 0 ? (
        <EmptyState title={filtered ? "Nenhum contato para esse filtro" : "Nenhum contato ainda"}>
          {filtered ? undefined : "Contatos são criados automaticamente quando alguém comenta ou escreve no Direct."}
        </EmptyState>
      ) : (
        <Card className="overflow-x-auto">
          <table className="w-full min-w-[760px] text-sm">
            <thead>
              <tr className="border-b text-left text-xs text-muted">
                <th className="px-5 py-3 font-medium">Contato</th>
                <th className="px-5 py-3 font-medium">Origem</th>
                <th className="px-5 py-3 font-medium">Etiquetas</th>
                <th className="px-5 py-3 font-medium">Status</th>
                <th className="px-5 py-3 text-right font-medium">Entrada</th>
                <th className="px-5 py-3 text-right font-medium">Última interação</th>
              </tr>
            </thead>
            <tbody className="divide-y">
              {rows.map((c) => (
                <tr key={c.id} className="transition-colors hover:bg-surface-2">
                  <td className="px-5 py-3">
                    <Link href={`/contatos/${c.id}`} className="font-medium hover:underline">
                      {contactDisplay(c)}
                    </Link>
                    {c.name && c.username && <div className="text-xs text-muted">@{c.username}</div>}
                  </td>
                  <td className="px-5 py-3 text-muted">{CONTACT_SOURCE[c.source]}</td>
                  <td className="px-5 py-3">
                    <div className="flex flex-wrap gap-1.5">
                      {c.contact_tags.length ? c.contact_tags.map((t) => <Badge key={t.tags.id}>{t.tags.name}</Badge>) : <span className="text-muted">—</span>}
                    </div>
                  </td>
                  <td className="px-5 py-3">
                    <Badge variant={CONTACT_STATUS[c.status].variant}>{CONTACT_STATUS[c.status].label}</Badge>
                  </td>
                  <td className="px-5 py-3 text-right text-muted tabular-nums">{formatDate(c.first_seen_at)}</td>
                  <td className="px-5 py-3 text-right text-muted tabular-nums">
                    {c.last_interaction_at ? formatDateTime(c.last_interaction_at) : "—"}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </Card>
      )}

      <div className="mt-3 flex items-center justify-between text-xs text-muted">
        <span>
          {formatNumber(total)} contato{total === 1 ? "" : "s"}
          {filtered ? " no filtro" : ""}
        </span>
        {pages > 1 && (
          <div className="flex items-center gap-2">
            {page > 1 && <Link href={pageLink(page - 1)} className="rounded px-2 py-1 hover:bg-surface-2">← Anterior</Link>}
            <span className="tabular-nums">Página {page} de {pages}</span>
            {page < pages && <Link href={pageLink(page + 1)} className="rounded px-2 py-1 hover:bg-surface-2">Próxima →</Link>}
          </div>
        )}
      </div>
    </>
  );
}
