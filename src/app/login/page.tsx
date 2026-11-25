import type { Metadata } from "next";
import { MessageCircle, TriangleAlert } from "lucide-react";
import { LoginForm } from "@/components/auth/login-form";
import { isSupabaseConfigured } from "@/lib/env";

export const metadata: Metadata = { title: "Entrar" };

export default async function LoginPage({ searchParams }: { searchParams: Promise<{ next?: string }> }) {
  const { next } = await searchParams;
  const configured = isSupabaseConfigured();

  return (
    <main className="flex min-h-screen items-center justify-center p-4">
      <div className="w-full max-w-sm animate-fade-in">
        <div className="mb-8 flex items-center justify-center gap-2.5">
          <div className="flex size-9 items-center justify-center rounded-lg bg-gradient-to-br from-primary to-accent">
            <MessageCircle className="size-5 text-white" />
          </div>
          <span className="text-lg font-semibold tracking-tight">ChatFlow</span>
        </div>

        <div className="rounded-xl border bg-surface p-6">
          <h1 className="text-base font-semibold">Entrar</h1>
          <p className="mb-5 mt-1 text-sm text-muted">Acesso restrito à equipe.</p>

          {configured ? (
            <LoginForm next={next ?? "/dashboard"} />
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
        </div>
        <p className="mt-4 text-center text-xs text-muted">Novos acessos são criados pelo administrador.</p>
      </div>
    </main>
  );
}
