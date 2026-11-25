"use client";

import { useState, useTransition } from "react";
import { RefreshCw } from "lucide-react";
import { fetchDirectNow } from "@/app/(app)/caixa-de-entrada/actions";
import { Button } from "@/components/ui/button";

/** Busca manual do Direct (a consulta automática fica desligada para poupar a cota da Meta). */
export function FetchDirectButton({ lastPolledLabel }: { lastPolledLabel: string }) {
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [pending, start] = useTransition();
  return (
    <div className="flex flex-col items-end gap-1">
      <Button
        variant="secondary"
        size="sm"
        disabled={pending}
        onClick={() =>
          start(async () => {
            const r = await fetchDirectNow();
            setMsg(r.message ? { ok: r.ok, text: r.message } : null);
          })
        }
      >
        <RefreshCw className={pending ? "animate-spin" : undefined} /> {pending ? "Buscando…" : "Buscar Direct agora"}
      </Button>
      <span className={`max-w-xs text-right text-xs ${msg && !msg.ok ? "text-danger" : "text-muted"}`}>
        {msg?.text ?? `Última busca: ${lastPolledLabel}`}
      </span>
    </div>
  );
}
