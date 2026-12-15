import Link from "next/link";
import type { Metadata } from "next";
import { TriangleAlert } from "lucide-react";
import { LoginForm } from "@/components/auth/login-form";
import { AuthShell } from "@/components/auth/auth-shell";
import { FacebookButton, OrDivider } from "@/components/auth/facebook-button";
import { isSupabaseConfigured } from "@/lib/env";

export const metadata: Metadata = { title: "Entrar" };

const ERRO: Record<string, string> = {
  facebook: "Não foi possível entrar com o Facebook. Tente de novo ou use e-mail e senha.",
  sessao: "Não foi possível concluir o acesso. O link pode ter expirado: tente de novo ou peça um novo em Esqueci minha senha.",
};

export default async function LoginPage({
  searchParams,
}: {
  searchParams: Promise<{ next?: string; erro?: string }>;
}) {
  const { next, erro } = await searchParams;
  const configured = isSupabaseConfigured();

  return (
    <AuthShell
      title="Entrar"
      subtitle="Bem-vindo de volta. Entre para ver o seu espaço de trabalho."
      footer={
        <>
          Ainda não tem conta?{" "}
          <Link href="/cadastro" className="font-medium text-primary hover:underline">
            Criar conta grátis
          </Link>
        </>
      }
    >
      {erro && ERRO[erro] && (
        <p role="alert" className="mb-4 rounded-lg border border-danger/30 bg-danger/10 px-3 py-2 text-sm text-danger">
          {ERRO[erro]}
        </p>
      )}

      {configured ? (
        <>
          <FacebookButton label="Entrar com o Facebook" />
          <OrDivider />
          <LoginForm next={next ?? "/dashboard"} />
        </>
      ) : (
        <div className="flex gap-3 rounded-lg border border-warning/30 bg-warning/10 p-3 text-sm">
          <TriangleAlert className="mt-0.5 size-4 shrink-0 text-warning" />
          <div>
            <p className="font-medium">Supabase não configurado</p>
            <p className="mt-1 text-muted">
              Preencha <code className="font-mono text-xs">NEXT_PUBLIC_SUPABASE_URL</code> e{" "}
              <code className="font-mono text-xs">NEXT_PUBLIC_SUPABASE_ANON_KEY</code> no{" "}
              <code className="font-mono text-xs">.env.local</code> e reinicie o servidor. Roteiro em{" "}
              <code className="font-mono text-xs">docs/SETUP-SUPABASE.md</code>.
            </p>
          </div>
        </div>
      )}
    </AuthShell>
  );
}
