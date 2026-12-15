import Link from "next/link";
import type { Metadata } from "next";
import { AuthShell } from "@/components/auth/auth-shell";
import { ForgotForm } from "@/components/auth/forgot-form";
import { isSupabaseConfigured } from "@/lib/env";

export const metadata: Metadata = { title: "Recuperar senha" };

export default function EsqueciSenhaPage() {
  return (
    <AuthShell
      title="Recuperar senha"
      subtitle="Informe o e-mail da sua conta. Se ele existir, enviaremos um link para criar uma nova senha."
      footer={
        <Link href="/login" className="font-medium text-primary hover:underline">
          Voltar para entrar
        </Link>
      }
    >
      {isSupabaseConfigured() ? (
        <ForgotForm />
      ) : (
        <p className="text-sm text-muted">Supabase não configurado. Veja docs/SETUP-SUPABASE.md.</p>
      )}
    </AuthShell>
  );
}
