import type { Metadata } from "next";
import { CircleCheck, KeyRound, ShieldCheck, TriangleAlert } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { WebhookDiagnostics, type EventRow } from "@/components/shared/webhook-diagnostics";
import { EmptyState } from "@/components/shared/empty-state";
import { PageHeader } from "@/components/shared/page-header";
import { DisconnectAccount } from "@/components/shared/disconnect-account";
import { ConnectInstagram } from "@/components/shared/connect-instagram";
import { getContext } from "@/lib/workspace";
import { formatDateTime } from "@/lib/utils";

export const metadata: Metadata = { title: "Conexão Instagram" };
export const dynamic = "force-dynamic";

const permissions = [
  { scope: "instagram_basic", use: "Identificar a conta conectada e listar publicações." },
  { scope: "instagram_manage_comments", use: "Ler comentários e responder." },
  { scope: "instagram_manage_messages", use: "Ler o Direct e enviar mensagens e respostas privadas." },
];

const rules = [
  "Direct: só é possível responder até 24 horas depois da última mensagem do contato.",
  "Comentário: uma única resposta privada por comentário, em até 7 dias.",
  "Sem mensagem ativa para quem nunca interagiu — o ChatFlow não tentará contornar isso.",
  "Direct iniciado pelo seguidor entra pelo botão \"Buscar Direct agora\" na caixa de entrada: o webhook de mensagens não é entregue sem App Review, e a consulta automática esgota a cota da Meta.",
];

const statusBadge = {
  active: { label: "Ativa", variant: "success" },
  error: { label: "Precisa reconectar", variant: "danger" },
  revoked: { label: "Revogada", variant: "neutral" },
} as const;

type AccountRow = {
  id: string;
  username: string | null;
  ig_user_id: string;
  status: keyof typeof statusBadge;
  last_polled_at: string | null;
  last_error: string | null;
  created_at: string;
};

export default async function ConexaoInstagramPage() {
  const { supabase, workspace, canAdmin } = await getContext();
  const [{ data: accounts }, { data: events }] = await Promise.all([
    supabase
      .from("connected_accounts")
      .select("id, username, ig_user_id, status, last_polled_at, last_error, created_at")
      .eq("workspace_id", workspace.id)
      .order("created_at"),
    supabase
      .from("webhook_events")
      .select("id, source, kind, field, is_echo, status, sender_ig_id, payload, received_at")
      .eq("workspace_id", workspace.id)
      .order("received_at", { ascending: false })
      .limit(30),
  ]);

  return (
    <>
      <PageHeader
        title="Conexão Instagram"
        description="Conexão oficial pela API da Meta. O ChatFlow nunca pede nem armazena a senha do Instagram."
      />

      <div className="grid grid-cols-1 gap-4 xl:grid-cols-2">
        <Card>
          <CardHeader>
            <CardTitle>Contas conectadas</CardTitle>
            <CardDescription>
              Conecte com o token gerado no painel do app da Meta (não expira). Para trocar o token, cole o novo: a conta é
              atualizada sem perder contatos nem automações.
            </CardDescription>
          </CardHeader>
          <CardContent>
            {!accounts?.length ? (
              <EmptyState title="Nenhuma conta conectada" />
            ) : (
              <ul className="divide-y">
                {(accounts as AccountRow[]).map((a) => (
                  <li key={a.id} className="space-y-1.5 py-3 first:pt-0 last:pb-0">
                    <div className="flex items-center justify-between gap-3">
                      <span className="text-sm font-medium">@{a.username ?? a.ig_user_id}</span>
                      <Badge variant={statusBadge[a.status].variant}>{statusBadge[a.status].label}</Badge>
                    </div>
                    <div className="flex items-center gap-1.5 text-xs text-muted">
                      {a.last_error ? (
                        <TriangleAlert className="size-3.5 text-danger" />
                      ) : (
                        <CircleCheck className="size-3.5 text-success" />
                      )}
                      {a.last_polled_at
                        ? `Última consulta do Direct: ${formatDateTime(a.last_polled_at)}`
                        : "Direct ainda não consultado"}
                    </div>
                    {a.last_error && <p className="text-xs text-danger">{a.last_error}</p>}
                    {canAdmin && a.status !== "revoked" && <DisconnectAccount accountId={a.id} />}
                  </li>
                ))}
              </ul>
            )}
            {canAdmin && (
              <div className="mt-4">
                <ConnectInstagram hasAccount={!!accounts?.length} />
              </div>
            )}
          </CardContent>
        </Card>

        <div className="space-y-4">
          <Card>
            <CardHeader>
              <CardTitle className="flex items-center gap-2">
                <KeyRound className="size-4 text-primary" /> Permissões usadas
              </CardTitle>
              <CardDescription>Configuração “API setup with Unified login” da Meta.</CardDescription>
            </CardHeader>
            <CardContent className="space-y-3">
              {permissions.map((p) => (
                <div key={p.scope}>
                  <code className="font-mono text-xs text-accent">{p.scope}</code>
                  <p className="mt-0.5 text-xs text-muted">{p.use}</p>
                </div>
              ))}
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle className="flex items-center gap-2">
                <ShieldCheck className="size-4 text-success" /> Regras da Meta que o motor vai respeitar
              </CardTitle>
            </CardHeader>
            <CardContent>
              <ul className="space-y-2 text-sm text-muted">
                {rules.map((r) => (
                  <li key={r} className="flex gap-2">
                    <span className="text-success">•</span>
                    {r}
                  </li>
                ))}
              </ul>
            </CardContent>
          </Card>
        </div>
      </div>

      <WebhookDiagnostics events={(events ?? []) as EventRow[]} />
    </>
  );
}
