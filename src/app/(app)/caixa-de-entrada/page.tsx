import type { Metadata } from "next";
import Link from "next/link";
import { Bot, Pause, Search, Zap } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Card } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { PageHeader } from "@/components/shared/page-header";
import { EmptyState } from "@/components/shared/empty-state";
import { AutoRefresh } from "@/components/shared/auto-refresh";
import { Composer } from "@/components/inbox/composer";
import { ConversationActions } from "@/components/inbox/conversation-actions";
import { FetchDirectButton } from "@/components/inbox/fetch-direct";
import { getContext } from "@/lib/workspace";
import { CONTACT_SOURCE, CONTACT_STATUS, contactDisplay, HANDLER, type ContactSource, type ContactStatus, type Handler, type SenderType } from "@/lib/labels";
import { cn, formatDate, formatDateTime } from "@/lib/utils";

export const metadata: Metadata = { title: "Caixa de entrada" };
export const dynamic = "force-dynamic";

type ContactRef = { id: string; username: string | null; name: string | null; ig_scoped_id: string };
type ConversationRow = {
  id: string;
  last_team_activity_at?: string | null;
  handler: Handler;
  automation_paused: boolean;
  ai_enabled: boolean;
  unread_count: number;
  last_message_at: string | null;
  last_message_preview: string | null;
  last_inbound_at: string | null;
  assigned_to: string | null;
  contacts: ContactRef;
};
type MessageRow = { id: string; direction: "inbound" | "outbound"; sender_type: SenderType; text: string | null; sent_at: string; sent_by: string | null };

const FILTERS = [
  { key: "todas", label: "Todas" },
  { key: "nao-lidas", label: "Não lidas" },
  { key: "minhas", label: "Minhas" },
  { key: "equipe", label: "Com a equipe" },
] as const;
type FilterKey = (typeof FILTERS)[number]["key"];

/** Remove caracteres com significado na sintaxe de filtro do PostgREST. */
const cleanSearch = (q: string) => q.replace(/[%,()*\\]/g, " ").trim().slice(0, 60);

function senderBadge(m: MessageRow, memberName: (id: string | null) => string) {
  if (m.sender_type === "ai") return <Badge variant="primary"><Bot className="size-3" /> IA</Badge>;
  if (m.sender_type === "automation") return <Badge variant="accent"><Zap className="size-3" /> Automação</Badge>;
  if (m.sender_type === "human") return <Badge variant="success">{m.sent_by ? memberName(m.sent_by) : "Equipe (app do Instagram)"}</Badge>;
  return null;
}

export default async function CaixaDeEntradaPage({
  searchParams,
}: {
  searchParams: Promise<{ c?: string; q?: string; f?: string }>;
}) {
  const sp = await searchParams;
  const filter: FilterKey = FILTERS.some((f) => f.key === sp.f) ? (sp.f as FilterKey) : "todas";
  const q = cleanSearch(sp.q ?? "");
  const { supabase, workspace, user } = await getContext();

  let list = supabase
    .from("conversations")
    .select(
      `id, handler, automation_paused, ai_enabled, unread_count, last_message_at, last_message_preview, last_inbound_at, assigned_to,
       contacts${q ? "!inner" : ""}(id, username, name, ig_scoped_id)`,
    )
    .eq("workspace_id", workspace.id)
    .order("last_message_at", { ascending: false, nullsFirst: false })
    .limit(50);
  if (q) list = list.or(`username.ilike.%${q}%,name.ilike.%${q}%`, { referencedTable: "contacts" });
  if (filter === "nao-lidas") list = list.gt("unread_count", 0);
  if (filter === "minhas") list = list.eq("assigned_to", user.id);
  if (filter === "equipe") list = list.eq("handler", "human");

  const [{ data: convData }, { data: membersData }, { data: accountsData }] = await Promise.all([
    list,
    supabase.from("workspace_members").select("user_id, profiles(full_name, email)").eq("workspace_id", workspace.id),
    supabase.from("connected_accounts").select("id, status, last_polled_at").eq("workspace_id", workspace.id),
  ]);
  const conversations = (convData ?? []) as unknown as ConversationRow[];
  const members = (membersData ?? []).map((m) => {
    const p = m.profiles as unknown as { full_name: string | null; email: string | null } | null;
    return { id: m.user_id as string, name: p?.full_name || p?.email || "Membro" };
  });
  const memberName = (id: string | null) => members.find((m) => m.id === id)?.name ?? "Equipe";
  const anyAccount = (accountsData ?? []).length > 0;
  const lastPolled = (accountsData ?? [])
    .map((a) => a.last_polled_at as string | null)
    .filter((v): v is string => !!v)
    .sort()
    .at(-1);

  const isUuid = (v?: string) => !!v && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(v);
  // Conversa pedida no link (o RLS garante que é do workspace) ou a mais recente da lista.
  const selectedId = isUuid(sp.c) ? sp.c : conversations[0]?.id;

  // Conversa selecionada (pode estar fora da lista filtrada, se veio por link)
  type SelectedConversation = ConversationRow & { account_id: string };
  type ContactDetail = {
    status: ContactStatus;
    source: ContactSource;
    first_seen_at: string;
    notes: string;
    contact_tags: { tags: { id: string; name: string } }[];
  };
  let selected: SelectedConversation | null = null;
  let messages: MessageRow[] = [];
  let contactDetail: ContactDetail | null = null;
  let accountActive = false;

  if (selectedId) {
    const { data: conv } = await supabase
      .from("conversations")
      .select(
        "id, account_id, handler, automation_paused, ai_enabled, unread_count, last_message_at, last_message_preview, last_inbound_at, assigned_to, last_team_activity_at, contacts(id, username, name, ig_scoped_id)",
      )
      .eq("id", selectedId)
      .maybeSingle();
    selected = conv as unknown as SelectedConversation | null;
    if (selected) {
      const [{ data: msgs }, { data: contact }] = await Promise.all([
        supabase
          .from("messages")
          .select("id, direction, sender_type, text, sent_at, sent_by")
          .eq("conversation_id", selected.id)
          .order("sent_at", { ascending: false })
          .limit(200),
        supabase
          .from("contacts")
          .select("status, source, first_seen_at, notes, contact_tags(tags(id, name))")
          .eq("id", selected.contacts.id)
          .maybeSingle(),
      ]);
      messages = ((msgs ?? []) as MessageRow[]).reverse();
      contactDetail = contact as unknown as ContactDetail | null;
      const accountId = selected.account_id;
      accountActive = (accountsData ?? []).some((a) => a.id === accountId && a.status === "active");
      // Abrir a conversa zera o contador de não lidas.
      if (selected.unread_count > 0) {
        await supabase.from("conversations").update({ unread_count: 0 }).eq("id", selected.id);
      }
    }
  }

  const link = (params: { c?: string; f?: string; q?: string }) => {
    const u = new URLSearchParams();
    const f = params.f ?? filter;
    const qq = params.q ?? q;
    if (params.c) u.set("c", params.c);
    if (f !== "todas") u.set("f", f);
    if (qq) u.set("q", qq);
    const s = u.toString();
    return `/caixa-de-entrada${s ? `?${s}` : ""}`;
  };

  return (
    <>
      <AutoRefresh seconds={10} />
      <PageHeader
        title="Caixa de entrada"
        description="Conversas do Direct, com identificação de quem respondeu. Mensagens novas do Direct entram quando você busca (economiza a cota da Meta)."
        actions={anyAccount ? <FetchDirectButton lastPolledLabel={lastPolled ? formatDateTime(lastPolled) : "nunca"} /> : undefined}
      />

      <Card className="grid min-h-[600px] grid-cols-1 overflow-hidden lg:grid-cols-[260px_minmax(0,1fr)] xl:grid-cols-[300px_minmax(0,1fr)_280px]">
        {/* 1. Lista de conversas */}
        <div className="flex flex-col border-b lg:border-b-0 lg:border-r">
          <div className="space-y-2 border-b p-3">
            <form className="relative" action="/caixa-de-entrada">
              {filter !== "todas" && <input type="hidden" name="f" value={filter} />}
              <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted" />
              <Input name="q" defaultValue={q} placeholder="Buscar por @usuário ou nome" className="pl-9" />
            </form>
            <div className="flex flex-wrap gap-1">
              {FILTERS.map((f) => (
                <Link
                  key={f.key}
                  href={link({ f: f.key })}
                  className={cn(
                    "rounded-md px-2 py-1 text-xs transition-colors",
                    filter === f.key ? "bg-primary/15 text-foreground" : "text-muted hover:bg-surface-2",
                  )}
                >
                  {f.label}
                </Link>
              ))}
            </div>
          </div>
          {conversations.length === 0 ? (
            <div className="p-3">
              <EmptyState title={q || filter !== "todas" ? "Nenhuma conversa neste filtro" : "Nenhuma conversa ainda"}>
                {!anyAccount
                  ? "Conecte uma conta do Instagram para receber conversas."
                  : q || filter !== "todas"
                    ? undefined
                    : "As conversas aparecem quando alguém escrever no Direct."}
              </EmptyState>
            </div>
          ) : (
            <ul className="max-h-[640px] divide-y overflow-y-auto">
              {conversations.map((c) => (
                <li key={c.id}>
                  <Link
                    href={link({ c: c.id })}
                    className={cn(
                      "flex flex-col gap-1 px-4 py-3 transition-colors hover:bg-surface-2",
                      c.id === selected?.id && "bg-surface-2",
                    )}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className={cn("truncate text-sm", c.unread_count > 0 ? "font-semibold" : "font-medium")}>
                        {contactDisplay(c.contacts)}
                      </span>
                      {c.unread_count > 0 && c.id !== selected?.id ? (
                        <span className="flex h-5 min-w-5 items-center justify-center rounded-full bg-primary px-1.5 text-[10px] font-semibold text-white">
                          {c.unread_count}
                        </span>
                      ) : (
                        c.last_message_at && <span className="shrink-0 text-[11px] text-muted tabular-nums">{formatDateTime(c.last_message_at)}</span>
                      )}
                    </div>
                    <span className="truncate text-xs text-muted">{c.last_message_preview ?? "—"}</span>
                    <div className="flex gap-1">
                      <Badge variant={HANDLER[c.handler].variant}>{HANDLER[c.handler].label}</Badge>
                      {c.automation_paused && <Badge><Pause className="size-3" /> Pausada</Badge>}
                    </div>
                  </Link>
                </li>
              ))}
            </ul>
          )}
        </div>

        {/* 2. Histórico */}
        <div className="flex min-h-[480px] flex-col border-b lg:border-b-0 lg:border-r">
          {!selected ? (
            <div className="flex flex-1 items-center justify-center p-6">
              <EmptyState title="Selecione uma conversa" />
            </div>
          ) : (
            <>
              <div className="flex items-center justify-between gap-3 border-b px-4 py-3">
                <div className="min-w-0 flex-1">
                  <Link href={`/contatos/${selected.contacts.id}`} className="block truncate text-sm font-medium hover:underline">
                    {contactDisplay(selected.contacts)}
                  </Link>
                  {selected.contacts.name && selected.contacts.username && (
                    <div className="text-xs text-muted">@{selected.contacts.username}</div>
                  )}
                </div>
                <div className="flex shrink-0 gap-1.5">
                  <Badge variant={HANDLER[selected.handler].variant}>{HANDLER[selected.handler].label}</Badge>
                  {selected.automation_paused && <Badge variant="warning"><Pause className="size-3" /> Automação pausada</Badge>}
                </div>
              </div>
              {(selected.handler === "human" || selected.automation_paused) && selected.last_team_activity_at && (
                <div className="border-b bg-success/5 px-4 py-1.5 text-[11px] text-muted">
                  Com a equipe. Sem nova ação da equipe, volta para a automação em{" "}
                  <span className="text-foreground tabular-nums">
                    {formatDateTime(new Date(new Date(selected.last_team_activity_at).getTime() + 24 * 3600_000).toISOString())}
                  </span>
                  .
                </div>
              )}
              <div className="flex max-h-[520px] flex-1 flex-col gap-4 overflow-y-auto p-4">
                {messages.length === 0 && <EmptyState title="Sem mensagens registradas" />}
                {messages.map((m) => {
                  const mine = m.direction === "outbound";
                  return (
                    <div key={m.id} className={cn("flex flex-col gap-1", mine ? "items-end" : "items-start")}>
                      <div
                        className={cn(
                          "max-w-[80%] whitespace-pre-wrap break-words rounded-2xl px-3.5 py-2 text-sm",
                          mine ? "rounded-br-sm bg-primary/20" : "rounded-bl-sm bg-surface-2",
                        )}
                      >
                        {m.text ?? <span className="italic text-muted">(anexo ou mensagem sem texto)</span>}
                      </div>
                      <div className="flex items-center gap-1.5 text-[11px] text-muted">
                        {senderBadge(m, memberName)}
                        <span className="tabular-nums">{formatDateTime(m.sent_at)}</span>
                      </div>
                    </div>
                  );
                })}
              </div>
              <Composer conversationId={selected.id} lastInboundAt={selected.last_inbound_at} accountActive={accountActive} />
            </>
          )}
        </div>

        {/* 3. Contato: abaixo da conversa em telas médias, à direita em telas grandes */}
        <div className="space-y-5 border-t p-4 text-sm lg:col-span-2 xl:col-span-1 xl:border-t-0">
          {selected && contactDetail ? (
            <>
              <div>
                <div className="text-xs text-muted">Status</div>
                <div className="mt-1">
                  <Badge variant={CONTACT_STATUS[contactDetail.status].variant}>{CONTACT_STATUS[contactDetail.status].label}</Badge>
                </div>
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <div className="text-xs text-muted">Origem</div>
                  <div className="mt-1">{CONTACT_SOURCE[contactDetail.source]}</div>
                </div>
                <div>
                  <div className="text-xs text-muted">Entrada</div>
                  <div className="mt-1 tabular-nums">{formatDate(contactDetail.first_seen_at)}</div>
                </div>
              </div>
              <div>
                <div className="text-xs text-muted">Etiquetas</div>
                <div className="mt-1.5 flex flex-wrap gap-1.5">
                  {contactDetail.contact_tags.length ? (
                    contactDetail.contact_tags.map((t) => <Badge key={t.tags.id}>{t.tags.name}</Badge>)
                  ) : (
                    <span className="text-muted">—</span>
                  )}
                </div>
              </div>
              {contactDetail.notes && (
                <div>
                  <div className="text-xs text-muted">Observações</div>
                  <p className="mt-1 whitespace-pre-wrap text-muted">{contactDetail.notes}</p>
                </div>
              )}
              <Link href={`/contatos/${selected.contacts.id}`} className="block text-xs text-accent hover:underline">
                Abrir ficha completa e editar →
              </Link>
              <div className="border-t pt-4">
                <ConversationActions
                  conversationId={selected.id}
                  handler={selected.handler}
                  automationPaused={selected.automation_paused}
                  assignedTo={selected.assigned_to}
                  members={members}
                />
              </div>
            </>
          ) : (
            <p className="text-muted">Nenhum contato selecionado.</p>
          )}
        </div>
      </Card>
    </>
  );
}
