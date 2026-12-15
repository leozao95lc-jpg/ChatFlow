"use client";

import { useActionState } from "react";
import { updateProfile, updateWorkspace, type FormState } from "@/app/(app)/configuracoes/actions";
import { Button } from "@/components/ui/button";
import { Field, Input } from "@/components/ui/input";
import { cn } from "@/lib/utils";

const initial: FormState = { ok: false, message: null };

function Feedback({ state }: { state: FormState }) {
  if (!state.message) return null;
  return (
    <p role="status" className={cn("text-xs", state.ok ? "text-success" : "text-danger")}>
      {state.message}
    </p>
  );
}

export function ProfileForm({ fullName, email }: { fullName: string | null; email: string }) {
  const [state, action, pending] = useActionState(updateProfile, initial);
  return (
    <form action={action} className="space-y-4">
      <Field label="Nome">
        <Input name="full_name" defaultValue={fullName ?? ""} maxLength={120} placeholder="Seu nome" />
      </Field>
      <Field label="E-mail" hint="O e-mail de acesso não pode ser alterado aqui.">
        <Input value={email} disabled readOnly />
      </Field>
      <div className="flex items-center gap-3">
        <Button type="submit" disabled={pending}>
          {pending ? "Salvando…" : "Salvar"}
        </Button>
        <Feedback state={state} />
      </div>
    </form>
  );
}

export function WorkspaceForm({ name, canAdmin }: { name: string; canAdmin: boolean }) {
  const [state, action, pending] = useActionState(updateWorkspace, initial);
  return (
    <form action={action} className="space-y-4">
      <Field label="Nome do espaço de trabalho">
        <Input name="name" defaultValue={name} maxLength={120} disabled={!canAdmin} required />
      </Field>
      <div className="flex items-center gap-3">
        <Button type="submit" disabled={pending || !canAdmin}>
          {pending ? "Salvando…" : "Salvar"}
        </Button>
        <Feedback state={state} />
      </div>
    </form>
  );
}
