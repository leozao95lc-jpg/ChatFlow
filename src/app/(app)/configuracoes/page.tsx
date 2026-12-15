import type { Metadata } from "next";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import Link from "next/link";
import { PageHeader } from "@/components/shared/page-header";
import { AddMemberForm, ChangePasswordForm, RemoveMemberButton } from "@/components/shared/team-forms";
import { ProfileForm, WorkspaceForm } from "@/components/shared/settings-forms";
import { getContext } from "@/lib/workspace";

export const metadata: Metadata = { title: "Configurações" };
export const dynamic = "force-dynamic";

const roleLabel = { owner: "Proprietário", admin: "Administrador", agent: "Atendente" } as const;

export default async function ConfiguracoesPage() {
  const { supabase, user, profile, workspace, role, canAdmin } = await getContext();
  const { data: members } = await supabase
    .from("workspace_members")
    .select("user_id, role, profiles(full_name, email)")
    .eq("workspace_id", workspace.id)
    .order("created_at");

  return (
    <>
      <PageHeader title="Configurações" description="Perfil, espaço de trabalho, equipe e privacidade dos dados." />

      <div className="grid grid-cols-1 gap-4 xl:grid-cols-2">
        <Card>
          <CardHeader>
            <CardTitle>Perfil</CardTitle>
            <CardDescription>Seus dados de acesso</CardDescription>
          </CardHeader>
          <CardContent>
            <ProfileForm fullName={profile.fullName} email={user.email} />
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle>Senha</CardTitle>
            <CardDescription>Recebeu uma senha provisória? Troque aqui no primeiro acesso.</CardDescription>
          </CardHeader>
          <CardContent>
            <ChangePasswordForm />
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle>Espaço de trabalho</CardTitle>
            <CardDescription>
              Seu papel: <span className="text-foreground">{roleLabel[role]}</span>
            </CardDescription>
          </CardHeader>
          <CardContent>
            <WorkspaceForm name={workspace.name} canAdmin={canAdmin} />
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle>Equipe</CardTitle>
            <CardDescription>
              {role === "owner"
                ? "Quem você adicionar entra neste espaço de trabalho, com o papel escolhido."
                : "Somente o proprietário adiciona ou remove pessoas."}
            </CardDescription>
          </CardHeader>
          <CardContent>
            <ul className="divide-y">
              {(members ?? []).map((m) => {
                const p = m.profiles as unknown as { full_name: string | null; email: string | null } | null;
                return (
                  <li key={m.user_id} className="flex items-center justify-between gap-3 py-2.5 text-sm first:pt-0 last:pb-0">
                    <div className="min-w-0">
                      <p className="truncate">{p?.full_name ?? p?.email ?? "Usuário"}</p>
                      {p?.full_name && <p className="truncate text-xs text-muted">{p.email}</p>}
                    </div>
                    <span className="flex items-center gap-1">
                      <Badge>{roleLabel[m.role as keyof typeof roleLabel]}</Badge>
                      {role === "owner" && m.user_id !== user.id && (
                        <RemoveMemberButton userId={m.user_id as string} label={p?.full_name ?? p?.email ?? "pessoa"} />
                      )}
                    </span>
                  </li>
                );
              })}
            </ul>
            {role === "owner" && (
              <div className="mt-4">
                <AddMemberForm />
              </div>
            )}
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle>Privacidade e dados (LGPD / RGPD)</CardTitle>
            <CardDescription>Onde atender pedidos de exclusão e cortar o acesso à conta.</CardDescription>
          </CardHeader>
          <CardContent className="space-y-2 text-sm text-muted">
            <p>
              <strong className="text-foreground">Excluir os dados de uma pessoa:</strong> abra a conversa na{" "}
              <Link href="/caixa-de-entrada" className="text-accent hover:underline">Caixa de entrada</Link>, clique no nome da pessoa e vá em Privacidade. Apaga ficha,
              conversa, mensagens, comentários e histórico de automações.
            </p>
            <p>
              <strong className="text-foreground">Desconectar a conta do Instagram:</strong> em{" "}
              <Link href="/conexao-instagram" className="text-accent hover:underline">Conexão Instagram</Link>. Apaga o
              token guardado e para as automações.
            </p>
            <p>Somente proprietário ou administrador. Cada exclusão fica na auditoria, sem dados pessoais.</p>
          </CardContent>
        </Card>
      </div>
    </>
  );
}
