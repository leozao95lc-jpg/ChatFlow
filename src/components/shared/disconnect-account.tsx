"use client";

import { useState, useTransition } from "react";
import { Unplug } from "lucide-react";
import { disconnectAccount } from "@/app/(app)/conexao-instagram/actions";
import { Button } from "@/components/ui/button";

/** Desconecta com segundo clique de confirmação: para tudo até reconectar. */
export function DisconnectAccount({ accountId }: { accountId: string }) {
  const [confirming, setConfirming] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const [pending, start] = useTransition();
  return (
    <div className="flex flex-wrap items-center gap-2">
      {confirming ? (
        <>
          <span className="text-xs text-danger">Automações e consulta do Direct param até reconectar.</span>
          <Button
            variant="danger"
            size="sm"
            disabled={pending}
            onClick={() =>
              start(async () => {
                const r = await disconnectAccount(accountId);
                setMessage(r.ok ? null : r.message);
                setConfirming(false);
              })
            }
          >
            {pending ? "Desconectando…" : "Confirmar"}
          </Button>
          <Button variant="secondary" size="sm" disabled={pending} onClick={() => setConfirming(false)}>
            Cancelar
          </Button>
        </>
      ) : (
        <Button variant="secondary" size="sm" onClick={() => setConfirming(true)}>
          <Unplug /> Desconectar
        </Button>
      )}
      {message && <span className="text-xs text-danger">{message}</span>}
    </div>
  );
}
