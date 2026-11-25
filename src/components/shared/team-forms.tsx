"use client";

import { useActionState, useState, useTransition } from "react";
import { Copy, KeyRound, Trash2, UserPlus } from "lucide-react";
import { addTeamMember, changePassword, removeTeamMember, type FormState, type MemberState } from "@/app/(app)/configuracoes/actions";
import { Button } from "@/components/ui/button";
import { Field, Input, Select } from "@/components/ui/input";
import { cn } from "@/lib/utils";

function Feedback({ state }: { state: FormState }) {
  if (!state.message) return null;
  return <p role="status" className={cn("text-xs", state.ok ? "text-success" : "text-danger")}>{state.message}</p>;
}

/** Adicionar pessoa: mostra a senha provisória UMA vez, para repassar. */
export function AddMemberForm() {
  const [state, action, pending] = useActionState<MemberState, FormData>(addTeamMember, { ok: false, message: null });
  const [open, setOpen] = useState(false);
  const [copied, setCopied] = useState(false);

  if (state.ok && state.password) {
    const text = `Acesso ao ChatFlow\nEndereço: ${typeof window !== "undefined" ? window.location.origin : ""}/login\nE-mail: ${state.email}\nSenha provisória: ${state.password}\nTroque a senha em Configurações no primeiro acesso.`;
    return (
      <div className="space-y-3 rounded-lg border border-success/30 bg-success/5 p-3 text-sm">
        <p className="font-medium">Acesso criado para {state.email}</p>
        <p className="text-xs text-muted">Copie e envie para a pessoa por um canal privado. A senha não aparece de novo.</p>
        <pre className="whitespace-pre-wrap rounded-md bg-surface-2 p-2 font-mono text-xs">{text}</pre>
        <div className="flex gap-2">
          <Button
            type="button"
            size="sm"
            onClick={async () => {
              await navigator.clipboard.writeText(text);
              setCopied(true);
            }}
          >
            <Copy /> {copied ? "Copiado" : "Copiar"}
          </Button>
          <Button type="button" size="sm" variant="secondary" onClick={() => window.location.reload()}>
            Concluir
          </Button>
        </div>
      </div>
    );
  }

  if (!open) {
    return (
      <Button type="button" size="sm" variant="secondary" onClick={() => setOpen(true)}>
        <UserPlus /> Adicionar pessoa
      </Button>
    );
  }
  return (
    <form action={action} className="space-y-3 rounded-lg border p-3">
      <Field label="E-mail">
        <Input name="email" type="email" required autoComplete="off" placeholder="pessoa@email.com" />
      </Field>
      <Field label="Nome (opcional)">
        <Input name="full_name" maxLength={120} />
      </Field>
      <Field label="Papel" hint="Atendente: caixa de entrada, contatos e automações. Administrador: também conta do Instagram, exclusão de dados e configurações.">
        <Select name="role" defaultValue="agent">
          <option value="agent">Atendente</option>
          <option value="admin">Administrador</option>
        </Select>
      </Field>
      <div className="flex items-center gap-2">
        <Button type="submit" size="sm" disabled={pending}>
          {pending ? "Criando…" : "Criar acesso"}
        </Button>
        <Button type="button" size="sm" variant="ghost" onClick={() => setOpen(false)}>
          Cancelar
        </Button>
        <Feedback state={state} />
      </div>
    </form>
  );
}

export function RemoveMemberButton({ userId, label }: { userId: string; label: string }) {
  const [confirming, setConfirming] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);
  const [pending, start] = useTransition();
  if (!confirming) {
    return (
      <Button type="button" size="icon" variant="ghost" aria-label={`Remover ${label}`} onClick={() => setConfirming(true)}>
        <Trash2 />
      </Button>
    );
  }
  return (
    <span className="flex items-center gap-1.5">
      {msg && <span className="text-xs text-danger">{msg}</span>}
      <Button
        type="button"
        size="sm"
        variant="danger"
        disabled={pending}
        onClick={() =>
          start(async () => {
            const r = await removeTeamMember(userId);
            if (!r.ok) setMsg(r.message);
          })
        }
      >
        {pending ? "Removendo…" : "Remover"}
      </Button>
      <Button type="button" size="sm" variant="ghost" disabled={pending} onClick={() => setConfirming(false)}>
        Cancelar
      </Button>
    </span>
  );
}

export function ChangePasswordForm() {
  const [state, action, pending] = useActionState(changePassword, { ok: false, message: null });
  return (
    <form action={action} className="space-y-3">
      <Field label="Nova senha" hint="Pelo menos 10 caracteres.">
        <Input name="password" type="password" autoComplete="new-password" required minLength={10} />
      </Field>
      <Field label="Repita a nova senha">
        <Input name="confirm" type="password" autoComplete="new-password" required minLength={10} />
      </Field>
      <div className="flex items-center gap-3">
        <Button type="submit" size="sm" disabled={pending}>
          <KeyRound /> {pending ? "Trocando…" : "Trocar senha"}
        </Button>
        <Feedback state={state} />
      </div>
    </form>
  );
}
