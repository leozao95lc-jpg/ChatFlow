import Link from "next/link";
import type { Metadata } from "next";
import { AuthShell } from "@/components/auth/auth-shell";
import { ResetForm } from "@/components/auth/reset-form";

export const metadata: Metadata = { title: "Nova senha" };

export default function RedefinirSenhaPage() {
  return (
    <AuthShell
      title="Criar nova senha"
      subtitle="Escolha uma senha com pelo menos 10 caracteres."
      footer={
        <Link href="/login" className="font-medium text-primary hover:underline">
          Voltar para entrar
        </Link>
      }
    >
      <ResetForm />
    </AuthShell>
  );
}
