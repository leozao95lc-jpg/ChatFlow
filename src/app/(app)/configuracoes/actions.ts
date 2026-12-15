"use server";

import { revalidatePath } from "next/cache";
import { getContext } from "@/lib/workspace";
import { createAdminClient } from "@/lib/supabase/admin";
import { ensureRoom } from "@/lib/limits";

export type FormState = { ok: boolean; message: string | null };

export async function updateProfile(_prev: FormState, form: FormData): Promise<FormState> {
  const { supabase, user } = await getContext();
  const fullName = String(form.get("full_name") ?? "").trim();
  if (fullName.length > 120) return { ok: false, message: "Nome muito longo (máximo 120 caracteres)." };

  // O RLS só permite alterar o próprio perfil.
  const { error } = await supabase.from("profiles").update({ full_name: fullName || null }).eq("id", user.id);
  if (error) return { ok: false, message: "Não foi possível salvar o perfil." };
  revalidatePath("/", "layout");
  return { ok: true, message: "Perfil salvo." };
}

export async function updateWorkspace(_prev: FormState, form: FormData): Promise<FormState> {
  const { supabase, workspace, canAdmin } = await getContext();
  if (!canAdmin) return { ok: false, message: "Somente administradores podem renomear o espaço de trabalho." };
  const name = String(form.get("name") ?? "").trim();
  if (!name || name.length > 120) return { ok: false, message: "Informe um nome entre 1 e 120 caracteres." };

  const { error } = await supabase.from("workspaces").update({ name }).eq("id", workspace.id);
  if (error) return { ok: false, message: "Não foi possível salvar." };
  revalidatePath("/", "layout");
  return { ok: true, message: "Espaço de trabalho atualizado." };
}

// ---------------------------------------------------------------- equipe

export type MemberState = FormState & { password?: string; email?: string };

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

/** Senha provisória legível (sem 0/O, 1/l), 14 caracteres. */
function temporaryPassword(): string {
  const chars = "ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnpqrstuvwxyz23456789";
  const bytes = crypto.getRandomValues(new Uint8Array(14));
  return Array.from(bytes, (b) => chars[b % chars.length]).join("");
}

/**
 * Adiciona uma pessoa à equipe: cria o login com senha provisória (mostrada uma
 * vez) e o banco a coloca neste espaço de trabalho com o papel escolhido.
 * Só o proprietário gerencia a equipe (mesma regra do RLS).
 */
export async function addTeamMember(_prev: MemberState, form: FormData): Promise<MemberState> {
  const { workspace, role, plan, supabase } = await getContext();
  if (role !== "owner") return { ok: false, message: "Somente o proprietário pode adicionar pessoas." };

  const email = String(form.get("email") ?? "").trim().toLowerCase();
  const fullName = String(form.get("full_name") ?? "").trim().slice(0, 120);
  const newRole = String(form.get("role") ?? "agent");
  if (!EMAIL_RE.test(email)) return { ok: false, message: "Informe um e-mail válido." };
  if (newRole !== "agent" && newRole !== "admin") return { ok: false, message: "Papel inválido." };

  const room = await ensureRoom(supabase, workspace.id, plan, "membros");
  if (!room.allowed) return { ok: false, message: room.message ?? "Limite do plano atingido." };

  const admin = createAdminClient();
  const { data: existing } = await admin.from("profiles").select("id").eq("email", email).maybeSingle();
  if (existing) return { ok: false, message: "Este e-mail já tem cadastro no ChatFlow." };

  const password = temporaryPassword();
  const { error } = await admin.auth.admin.createUser({
    email,
    password,
    email_confirm: true,
    user_metadata: fullName ? { full_name: fullName } : {},
    // app_metadata: só o servidor grava; o banco usa para colocar a pessoa nesta equipe.
    app_metadata: { chatflow_workspace: workspace.id, chatflow_role: newRole },
  });
  if (error) {
    console.error("[equipe] criar usuário:", error.message);
    return { ok: false, message: /registered|exists/i.test(error.message) ? "Este e-mail já tem cadastro." : "Não foi possível criar o acesso." };
  }
  revalidatePath("/configuracoes");
  return { ok: true, message: "Acesso criado.", password, email };
}

/** Remove da equipe. Sem outro espaço de trabalho, o login também é apagado. */
export async function removeTeamMember(userId: string): Promise<FormState> {
  const { workspace, role, user } = await getContext();
  if (role !== "owner") return { ok: false, message: "Somente o proprietário pode remover pessoas." };
  if (userId === user.id) return { ok: false, message: "Você não pode remover a si mesmo." };

  const admin = createAdminClient();
  const { error } = await admin.from("workspace_members").delete().eq("workspace_id", workspace.id).eq("user_id", userId);
  if (error) return { ok: false, message: error.message.includes("owner") ? "A equipe precisa de pelo menos um proprietário." : "Não foi possível remover." };

  const { count } = await admin.from("workspace_members").select("user_id", { count: "exact", head: true }).eq("user_id", userId);
  if (!count) {
    const { error: delErr } = await admin.auth.admin.deleteUser(userId);
    if (delErr) console.error("[equipe] apagar login:", delErr.message);
  }
  revalidatePath("/configuracoes");
  return { ok: true, message: "Pessoa removida." };
}

/** Troca da própria senha (ex.: depois de entrar com a senha provisória). */
export async function changePassword(_prev: FormState, form: FormData): Promise<FormState> {
  const { supabase } = await getContext();
  const password = String(form.get("password") ?? "");
  const confirm = String(form.get("confirm") ?? "");
  if (password.length < 10) return { ok: false, message: "Use pelo menos 10 caracteres." };
  if (password !== confirm) return { ok: false, message: "As senhas não conferem." };
  const { error } = await supabase.auth.updateUser({ password });
  if (error) return { ok: false, message: /same|different/i.test(error.message) ? "A nova senha precisa ser diferente da atual." : "Não foi possível trocar a senha." };
  return { ok: true, message: "Senha trocada." };
}
