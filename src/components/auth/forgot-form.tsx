"use client";

import { useActionState } from "react";
import { requestPasswordReset, type ForgotState } from "@/app/esqueci-senha/actions";
import { Button } from "@/components/ui/button";
import { Field, Input } from "@/components/ui/input";

export function ForgotForm() {
  const [state, action, pending] = useActionState<ForgotState, FormData>(requestPasswordReset, {
    status: "idle",
    error: null,
    email: "",
  });

  if (state.status === "sent") {
    return (
      <div role="status" className="rounded-lg border border-teal-200 bg-teal-50 p-4 text-sm text-slate-700">
        <p className="font-medium">Verifique a sua caixa de entrada.</p>
        <p className="mt-1 text-muted">Se houver uma conta para este e-mail, o link de redefinição já foi enviado. Confira também o spam.</p>
      </div>
    );
  }

  return (
    <form action={action} className="space-y-4">
      <Field label="E-mail">
        <Input name="email" type="email" autoComplete="email" required autoFocus defaultValue={state.email} />
      </Field>
      {state.error && (
        <p role="alert" className="rounded-lg border border-danger/30 bg-danger/10 px-3 py-2 text-sm text-danger">
          {state.error}
        </p>
      )}
      <Button type="submit" className="w-full" disabled={pending}>
        {pending ? "Enviando…" : "Enviar link"}
      </Button>
    </form>
  );
}
