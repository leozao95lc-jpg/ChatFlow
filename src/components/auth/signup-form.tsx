"use client";

import { useActionState } from "react";
import { signUp } from "@/app/cadastro/actions";
import { EMPTY_SIGNUP, type SignUpState } from "@/app/cadastro/state";
import { Button } from "@/components/ui/button";
import { Field, Input } from "@/components/ui/input";

export function SignUpForm() {
  const [state, action, pending] = useActionState<SignUpState, FormData>(signUp, EMPTY_SIGNUP);

  if (state.status === "check-email") {
    return (
      <div className="space-y-2 text-sm">
        <p className="font-medium">Confira seu e-mail</p>
        <p className="text-muted">
          Enviamos um link de confirmação para <span className="text-foreground">{state.values.email}</span>. Clique nele
          para ativar sua conta e entrar no ChatFlow.
        </p>
      </div>
    );
  }

  const v = state.values;
  return (
    <form action={action} className="space-y-4">
      <Field label="Seu nome">
        <Input name="full_name" autoComplete="name" required defaultValue={v.fullName} />
      </Field>
      <Field label="Nome do espaço de trabalho" hint="Normalmente o nome da sua empresa ou da sua marca.">
        <Input name="workspace_name" required defaultValue={v.workspaceName} />
      </Field>
      <Field label="E-mail">
        <Input name="email" type="email" autoComplete="email" required defaultValue={v.email} />
      </Field>
      <Field label="Senha" hint="Pelo menos 10 caracteres.">
        <Input name="password" type="password" autoComplete="new-password" required minLength={10} />
      </Field>
      <Field label="Confirme a senha">
        <Input name="confirm" type="password" autoComplete="new-password" required minLength={10} />
      </Field>
      {state.status === "error" && (
        <p role="alert" className="rounded-lg border border-danger/30 bg-danger/10 px-3 py-2 text-sm text-danger">
          {state.error}
        </p>
      )}
      <Button type="submit" className="w-full" disabled={pending}>
        {pending ? "Criando conta…" : "Criar conta grátis"}
      </Button>
    </form>
  );
}
