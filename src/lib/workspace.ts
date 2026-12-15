import "server-only";
import { cache } from "react";
import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { planOf } from "@/lib/plans";

export type MemberRole = "owner" | "admin" | "agent";

/**
 * Usuário logado + workspace ativo. Cacheado por requisição.
 * Hoje usa o primeiro workspace do usuário; a troca entre workspaces entra
 * quando houver mais de um em uso.
 */
export const getContext = cache(async () => {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) redirect("/login");

  const [{ data: membership, error: memberErr }, { data: profile }] = await Promise.all([
    supabase
      .from("workspace_members")
      .select("role, workspaces(id, name, plan)")
      .eq("user_id", user.id)
      .order("created_at")
      .limit(1)
      .maybeSingle(),
    supabase.from("profiles").select("full_name, email").eq("id", user.id).maybeSingle(),
  ]);

  if (memberErr) {
    // Erro do banco (ex.: permissão negada) não pode ser confundido com "sem workspace".
    throw new Error(`Falha ao ler o espaço de trabalho: ${memberErr.message} (código ${memberErr.code}). Rode "npm run migrar".`);
  }
  const ws = membership?.workspaces as unknown as { id: string; name: string; plan: string | null } | null;
  if (!membership || !ws) {
    throw new Error('Usuário sem espaço de trabalho. Rode "npm run migrar" para corrigir usuários criados antes das migrations.');
  }

  return {
    supabase,
    user: { id: user.id, email: user.email ?? profile?.email ?? "" },
    profile: { fullName: (profile?.full_name as string | null) ?? null },
    workspace: { id: ws.id, name: ws.name },
    plan: planOf(ws.plan),
    role: membership.role as MemberRole,
    canAdmin: membership.role === "owner" || membership.role === "admin",
  };
});
