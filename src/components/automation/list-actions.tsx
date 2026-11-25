"use client";

import { useState, useTransition } from "react";
import { Copy, Pause, Play, Trash2 } from "lucide-react";
import { deleteAutomation, duplicateAutomation, setAutomationStatus } from "@/app/(app)/automacoes/actions";
import { Button } from "@/components/ui/button";

export function AutomationRowActions({ id, name, status, published }: { id: string; name: string; status: string; published: boolean }) {
  const [pending, start] = useTransition();
  const [msg, setMsg] = useState<string | null>(null);
  return (
    <div className="flex items-center justify-end gap-1">
      {msg && <span className="mr-2 text-xs text-danger">{msg}</span>}
      {published && (
        <Button
          variant="ghost"
          size="icon"
          disabled={pending}
          aria-label={status === "active" ? "Pausar" : "Ativar"}
          title={status === "active" ? "Pausar" : "Ativar"}
          onClick={() => start(async () => setMsg((await setAutomationStatus(id, status === "active" ? "paused" : "active")).message))}
        >
          {status === "active" ? <Pause /> : <Play />}
        </Button>
      )}
      <Button variant="ghost" size="icon" disabled={pending} aria-label="Duplicar" title="Duplicar" onClick={() => start(() => duplicateAutomation(id))}>
        <Copy />
      </Button>
      <Button
        variant="ghost"
        size="icon"
        disabled={pending}
        aria-label="Excluir"
        title="Excluir"
        onClick={() => {
          if (!confirm(`Excluir a automação "${name}"? O histórico de execuções dela também será apagado.`)) return;
          start(async () => setMsg((await deleteAutomation(id)).message));
        }}
      >
        <Trash2 />
      </Button>
    </div>
  );
}
