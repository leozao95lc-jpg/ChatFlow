import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { ArrowLeft, Bot, MessageCircle, MessageSquare, Zap } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { PageHeader } from "@/components/shared/page-header";
import { DeleteContactData } from "@/components/contacts/delete-contact";
import { EmptyState } from "@/components/shared/empty-state";
import { ContactEditForm, TagEditor } from "@/components/contacts/contact-forms";
import { getContext } from "@/lib/workspace";
import { CONTACT_SOURCE, CONTACT_STATUS, contactDisplay, type ContactSource, type ContactStatus, type SenderType } from "@/lib/labels";
import { replyWindow } from "@/lib/messaging-window";
import { cn, formatDate, formatDateTime } from "@/lib/utils";

export const metadata: Metadata = { title: "Contato" };
export const dynamic = "force-dynamic";

type Contact = {
  id: string;
  username: string | null;
  name: string | null;
  ig_scoped_id: string;
  source: ContactSource;
  status: ContactStatus;
  notes: string;
  first_seen_at: string;
  last_interaction_at: string | null;
  connected_accounts: { username: string | null } | null;
  contact_tags: { tags: { id: string; name: string } }[];
};

type HistoryItem =
  | { kind: "message"; id: string; at: string; text: string | null; direction: "inbound" | "outbound"; sender: SenderType }
  | { kind: "comment"; id: string; at: string; text: string | null };

export default async function ContatoPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(id)) notFound();

  const { supabase, canAdmin } = await getContext();
  const { data } = await supabase
    .from("contacts")
    .select(
      "id, username, name, ig_scoped_id, source, status, notes, first_seen_at, last_interaction_at, connected_accounts(username), contact_tags(tags(id, name))",
    )
    .eq("id", id)
    .maybeSingle();
  const contact = data as unknown as Contact | null;
  if (!contact) notFound(); // inexistente ou de outro workspace (RLS)

  const [{ data: conv }, { data: comments }] = await Promise.all([
    supabase.from("conversations").select("id, last_inbound_at").eq("contact_id", id).maybeSingle(),
    supabase
      .from("webhook_events")
      .select("id, occurred_at, payload")
      .eq("contact_id", id)
      .eq("kind", "comentario")
      .order("occurred_at", { ascending: false })
      .limit(100),
  ]);
  const { data: msgs } = conv
    ? await supabase
        .from("messages")
        .select("id, sent_at, text, direction, sender_type")
        .eq("conversation_id", conv.id)
        .order("sent_at", { ascending: false })
        .limit(200)
    : { data: [] };

  const history: HistoryItem[] = [
    ...(msgs ?? []).map((m) => ({
      kind: "message" as const,
      id: m.id as string,
      at: m.sent_at as string,
      text: m.text as string | null,
      direction: m.direction as "inbound" | "outbound",
      sender: m.sender_type as SenderType,
    })),
    ...(comments ?? []).map((c) => ({
      kind: "comment" as const,
      id: c.id as string,
      at: c.occurred_at as string,
      text: ((c.payload as { text?: string | null } | null)?.text ?? null) as string | null,
    })),
  ].sort((a, b) => b.at.localeCompare(a.at));

  const replyWin = conv ? replyWindow(conv.last_inbound_at) : null;
  const tags = contact.contact_tags.map((t) => t.tags);

  return (
    <>
      <Link href="/caixa-de-entrada" className="mb-3 inline-flex items-center gap-1.5 text-xs text-muted hover:text-foreground">
        <ArrowLeft className="size-3.5" /> Caixa de entrada
      </Link>
      <PageHeader
        title={contactDisplay(contact)}
        description={`${contact.username ? `@${contact.username} · ` : ""}via @${contact.connected_accounts?.username ?? "conta"} · entrou em ${formatDate(contact.first_seen_at)}`}
        actions={
          conv ? (
            <Link
              href={`/caixa-de-entrada?c=${conv.id}`}
              className="inline-flex h-9 items-center gap-2 rounded-lg bg-primary px-4 text-sm font-medium text-white hover:bg-primary-hover"
            >
              <MessageCircle className="size-4" /> Abrir conversa
            </Link>
          ) : undefined
        }
      />

      <div className="grid grid-cols-1 gap-4 xl:grid-cols-[360px_1fr]">
        <div className="space-y-4">
          <Card>
            <CardHeader>
              <CardTitle>Dados</CardTitle>
              <CardDescription className="flex flex-wrap gap-1.5 pt-1">
                <Badge variant={CONTACT_STATUS[contact.status].variant}>{CONTACT_STATUS[contact.status].label}</Badge>
                <Badge>Origem: {CONTACT_SOURCE[contact.source]}</Badge>
                {replyWin && (replyWin.open ? <Badge variant="success">Janela de resposta aberta</Badge> : <Badge>Janela de resposta fechada</Badge>)}
              </CardDescription>
            </CardHeader>
            <CardContent>
              <ContactEditForm contactId={contact.id} name={contact.name} status={contact.status} notes={contact.notes} />
            </CardContent>
          </Card>
          <Card>
            <CardHeader>
              <CardTitle>Etiquetas</CardTitle>
            </CardHeader>
            <CardContent>
              <TagEditor contactId={contact.id} tags={tags} />
            </CardContent>
          </Card>
          {canAdmin && (
            <Card>
              <CardHeader>
                <CardTitle>Privacidade</CardTitle>
                <CardDescription>Para pedidos de exclusão de dados (LGPD / RGPD).</CardDescription>
              </CardHeader>
              <CardContent>
                <DeleteContactData contactId={contact.id} label={contactDisplay(contact)} />
              </CardContent>
            </Card>
          )}
        </div>

        <Card>
          <CardHeader>
            <CardTitle>Histórico</CardTitle>
            <CardDescription>Comentários e mensagens do Direct, do mais recente para o mais antigo</CardDescription>
          </CardHeader>
          <CardContent>
            {history.length === 0 ? (
              <EmptyState title="Sem interações registradas" />
            ) : (
              <ol className="relative space-y-4 border-l pl-5">
                {history.map((h) => (
                  <li key={`${h.kind}-${h.id}`} className="relative">
                    <span
                      className={cn(
                        "absolute -left-[27px] top-1 flex size-3.5 items-center justify-center rounded-full border-2 border-background",
                        h.kind === "comment" ? "bg-accent" : h.direction === "inbound" ? "bg-muted" : "bg-primary",
                      )}
                    />
                    <div className="flex flex-wrap items-center gap-1.5 text-[11px] text-muted">
                      {h.kind === "comment" ? (
                        <Badge variant="accent"><MessageSquare className="size-3" /> Comentário</Badge>
                      ) : h.direction === "inbound" ? (
                        <Badge>Direct do contato</Badge>
                      ) : h.sender === "ai" ? (
                        <Badge variant="primary"><Bot className="size-3" /> IA</Badge>
                      ) : h.sender === "automation" ? (
                        <Badge variant="accent"><Zap className="size-3" /> Automação</Badge>
                      ) : (
                        <Badge variant="success">Equipe</Badge>
                      )}
                      <span className="tabular-nums">{formatDateTime(h.at)}</span>
                    </div>
                    <p className="mt-1 whitespace-pre-wrap break-words text-sm">
                      {h.text ?? <span className="italic text-muted">(sem texto)</span>}
                    </p>
                  </li>
                ))}
              </ol>
            )}
          </CardContent>
        </Card>
      </div>
    </>
  );
}
