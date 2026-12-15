import type { Metadata } from "next";
import Link from "next/link";
import { TriangleAlert } from "lucide-react";
import { SignUpForm } from "@/components/auth/signup-form";
import { FacebookButton, OrDivider } from "@/components/auth/facebook-button";
import { AuthShell } from "@/components/auth/auth-shell";
import { isSupabaseConfigured } from "@/lib/env";

export const metadata: Metadata = { title: "Criar conta" };

export default function SignUpPage() {
  const configured = isSupabaseConfigured();

  return (
    <AuthShell
      title="Criar conta grátis"
      subtitle="Sem cartão. Você já começa com o espaço de trabalho pronto."
      footer={
        <>
          Já tem conta?{" "}
          <Link href="/login" className="font-medium text-primary hover:underline">
            Entrar
          </Link>
        </>
      }
    >
      {configured ? (
        <>
          <FacebookButton label="Criar conta com o Facebook" />
          <OrDivider />
          <SignUpForm />
        </>
      ) : (
        <div className="flex gap-3 rounded-lg border border-warning/30 bg-warning/10 p-3 text-sm">
          <TriangleAlert className="mt-0.5 size-4 shrink-0 text-warning" />
          <p className="text-muted">O Supabase ainda não está configurado neste ambiente.</p>
        </div>
      )}
    </AuthShell>
  );
}
