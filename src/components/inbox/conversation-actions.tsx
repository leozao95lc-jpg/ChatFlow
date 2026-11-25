"use client";

import { useState, useTransition } from "react";
import { ArrowRightLeft, Hand, Pause, Play, Workflow } from "lucide-react";
import {
  assignTo,
  returnToAutomation,
  setAutomationPaused,
  takeOver,
  type ActionResult,
} from "@/app/(app)/caixa-de-entrada/actions";
import { Button } from "@/components/ui/button";
import { Select } from "@/components/ui/input";

type Props = {
  conversationId: string;
  handler: "automation" | "ai" | "human";
  automationPaused: boolean;
  assignedTo: string | null;
  members: { id: string; name: string }[];
};

export function ConversationActions(p: Props) {
  const [pending, start] = useTransition();
  const [msg, setMsg] = useState<string | null>(null);
  const run = (fn: () => Promise<ActionResult>) =>
    start(async () => {
      const r = await fn();
      setMsg(r.ok ? null : r.message);
    });

  return (
    <div className="flex flex-col gap-2">
      {p.handler !== "human" ? (
        <Button variant="secondary" size="sm" disabled={pending} onClick={() => run(() => takeOver(p.conversationId))}>
          <Hand /> Assumir atendimento
        </Button>
      ) : (
        <Button variant="secondary" size="sm" disabled={pending} onClick={() => run(() => returnToAutomation(p.conversationId))}>
          <Workflow /> Devolver para automação
        </Button>
      )}
      <Button
        variant="secondary"
        size="sm"
        disabled={pending}
        onClick={() => run(() => setAutomationPaused(p.conversationId, !p.automationPaused))}
      >
        {p.automationPaused ? <Play /> : <Pause />} {p.automationPaused ? "Retomar automação" : "Pausar automação"}
      </Button>

      <label className="mt-2 flex flex-col gap-1.5">
        <span className="flex items-center gap-1.5 text-xs text-muted">
          <ArrowRightLeft className="size-3.5" /> Responsável
        </span>
        <Select
          value={p.assignedTo ?? ""}
          disabled={pending}
          onChange={(e) => run(() => assignTo(p.conversationId, e.target.value || null))}
        >
          <option value="">Ninguém</option>
          {p.members.map((m) => (
            <option key={m.id} value={m.id}>
              {m.name}
            </option>
          ))}
        </Select>
      </label>
      {msg && <p className="text-xs text-danger">{msg}</p>}
    </div>
  );
}
