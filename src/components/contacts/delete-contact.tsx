"use client";

import { useState, useTransition } from "react";
import { Trash2 } from "lucide-react";
import { deleteContactData } from "@/app/(app)/contatos/actions";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";

/** Exclusão definitiva, com confirmação digitada (não dá para desfazer). */
export function DeleteContactData({ contactId, label }: { contactId: string; label: string }) {
  const [open, setOpen] = useState(false);
  const [text, setText] = useState("");
  const [message, setMessage] = useState<string | null>(null);
  const [pending, start] = useTransition();

  if (!open) {
    return (
      <Button variant="danger" size="sm" onClick={() => setOpen(true)}>
        <Trash2 /> Excluir dados deste contato
      </Button>
    );
  }
  return (
    <div className="space-y-3 rounded-lg border border-danger/30 bg-danger/5 p-3 text-sm">
      <p>
        Apaga <strong>definitivamente</strong> a ficha de {label}, etiquetas, conversa, mensagens, comentários recebidos e
        histórico de automações. Não dá para desfazer. Se a pessoa voltar a interagir, entra como contato novo.
      </p>
      <p className="text-xs text-muted">Digite EXCLUIR para confirmar.</p>
      <Input value={text} onChange={(e) => setText(e.target.value)} placeholder="EXCLUIR" aria-label="Confirmação" />
      {message && <p className="text-xs text-danger">{message}</p>}
      <div className="flex gap-2">
        <Button
          variant="danger"
          size="sm"
          disabled={pending || text.trim().toUpperCase() !== "EXCLUIR"}
          onClick={() =>
            start(async () => {
              const r = await deleteContactData(contactId, text);
              if (r && !r.ok) setMessage(r.message);
            })
          }
        >
          {pending ? "Excluindo…" : "Excluir definitivamente"}
        </Button>
        <Button variant="secondary" size="sm" disabled={pending} onClick={() => { setOpen(false); setText(""); setMessage(null); }}>
          Cancelar
        </Button>
      </div>
    </div>
  );
}
