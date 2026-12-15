"use server";

import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import type { SignUpState, SignUpValues } from "./state";

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

/**
 * Cadastro público. O banco cria o espaço de trabalho com o nome informado e
 * coloca a pessoa nele como proprietária (gatilho handle_new_user).
 * Com a confirmação de e-mail ligada no Supabase, a conta só entra depois do link.
 */
export async function signUp(_prev: SignUpState, form: FormData): Promise<SignUpState> {
  const fullName = String(form.get("full_name") ?? "").trim().slice(0, 120);
  const values: SignUpValues = {
    fullName,
    // Sem campo próprio: o espaço começa com o nome da pessoa e pode ser renomeado em Configurações.
    workspaceName: `Espaço de ${fullName.split(" ")[0] || "trabalho"}`.slice(0, 120),
    email: String(form.get("email") ?? "").trim().toLowerCase(),
  };
  const password = String(form.get("password") ?? "");
  const confirm = String(form.get("confirm") ?? "");

  const fail = (error: string): SignUpState => ({ status: "error", error, values });
  if (!values.fullName) return fail("Informe seu nome.");
  if (!EMAIL_RE.test(values.email)) return fail("Informe um e-mail válido.");
  if (password.length < 10) return fail("Use uma senha com pelo menos 10 caracteres.");
  if (password !== confirm) return fail("As senhas não conferem.");

  const supabase = await createClient();
  const { data, error } = await supabase.auth.signUp({
    email: values.email,
    password,
    options: {
      data: { full_name: values.fullName, workspace_name: values.workspaceName },
    },
  });
  if (error) {
    console.error("[cadastro] signUp:", error.message);
    // Mensagem genérica: não revela se o e-mail já tem conta.
    return fail("Não foi possível criar a conta. Confira os dados ou tente de novo em instantes.");
  }

  // Sem sessão: o Supabase enviou o e-mail de confirmação.
  if (!data.session) return { status: "check-email", error: null, values };
  redirect("/dashboard");
}
