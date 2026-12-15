"use client";

import { useActionState } from "react";
import { updatePassword, type ResetState } from "@/app/redefinir-senha/actions";
import { Button } from "@/components/ui/button";
import { Field, Input } from "@/components/ui/input";

export function ResetForm() {
  const [state, action, pending] = useActionState<ResetState, FormData>(updatePassword, { error: null });

  return (
    <form action={action} className="space-y-4">
      <Field label="Nova senha">
        <Input name="password" type="password" autoComplete="new-password" required minLength={10} autoFocus />
      </Field>
      <Field label="Repita a nova senha">
        <Input name="confirm" type="password" autoComplete="new-password" required minLength={10} />
      </Field>
      {state.error && (
        <p role="alert" className="rounded-lg border border-danger/30 bg-danger/10 px-3 py-2 text-sm text-danger">
          {state.error}
        </p>
      )}
      <Button type="submit" className="w-full" disabled={pending}>
        {pending ? "Salvando…" : "Salvar nova senha"}
      </Button>
    </form>
  );
}
