"use client";

import { useActionState, useTransition } from "react";
import { Plus, X } from "lucide-react";
import { addTag, removeTag, updateContact, type FormState } from "@/app/(app)/contatos/actions";
import { Button } from "@/components/ui/button";
import { Field, Input, Select, Textarea } from "@/components/ui/input";
import { CONTACT_STATUS, type ContactStatus } from "@/lib/labels";
import { cn } from "@/lib/utils";

const initial: FormState = { ok: false, message: null };

export function ContactEditForm({
  contactId,
  name,
  status,
  notes,
}: {
  contactId: string;
  name: string | null;
  status: ContactStatus;
  notes: string;
}) {
  const [state, action, pending] = useActionState(updateContact.bind(null, contactId), initial);
  return (
    <form action={action} className="space-y-4">
      <Field label="Nome" hint="O Instagram não informa o nome; preencha se souber.">
        <Input name="name" defaultValue={name ?? ""} maxLength={120} />
      </Field>
      <Field label="Status">
        <Select name="status" defaultValue={status}>
          {Object.entries(CONTACT_STATUS).map(([k, v]) => (
            <option key={k} value={k}>
              {v.label}
            </option>
          ))}
        </Select>
      </Field>
      <Field label="Observações">
        <Textarea name="notes" defaultValue={notes} maxLength={5000} rows={5} />
      </Field>
      <div className="flex items-center gap-3">
        <Button type="submit" disabled={pending}>
          {pending ? "Salvando…" : "Salvar"}
        </Button>
        {state.message && (
          <span role="status" className={cn("text-xs", state.ok ? "text-success" : "text-danger")}>
            {state.message}
          </span>
        )}
      </div>
    </form>
  );
}

export function TagEditor({ contactId, tags }: { contactId: string; tags: { id: string; name: string }[] }) {
  const [state, action, pending] = useActionState(addTag.bind(null, contactId), initial);
  const [removing, start] = useTransition();
  return (
    <div className="space-y-3">
      <div className="flex flex-wrap gap-1.5">
        {tags.length === 0 && <span className="text-sm text-muted">Nenhuma etiqueta.</span>}
        {tags.map((t) => (
          <span key={t.id} className="inline-flex items-center gap-1 rounded-md border bg-surface-2 py-0.5 pl-2 pr-1 text-xs">
            {t.name}
            <button
              type="button"
              aria-label={`Remover etiqueta ${t.name}`}
              disabled={removing}
              onClick={() => start(async () => void (await removeTag(contactId, t.id)))}
              className="rounded p-0.5 text-muted hover:bg-surface-3 hover:text-foreground"
            >
              <X className="size-3" />
            </button>
          </span>
        ))}
      </div>
      <form action={action} className="flex gap-2">
        <Input name="tag" placeholder="Nova etiqueta (ex.: lead, ebook)" maxLength={40} className="h-8 text-xs" />
        <Button type="submit" size="sm" variant="secondary" disabled={pending}>
          <Plus /> Adicionar
        </Button>
      </form>
      {state.message && <p className="text-xs text-danger">{state.message}</p>}
    </div>
  );
}
