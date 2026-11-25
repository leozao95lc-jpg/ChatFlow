"use client";

import { useState, useTransition } from "react";
import { ShieldCheck, Users } from "lucide-react";
import { updateTestMode } from "@/app/(app)/automacoes/actions";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/input";
import { cn } from "@/lib/utils";

/** Quem recebe as respostas: só as contas de teste, ou todo mundo. Vale na hora, sem publicar. */
export function TestModeCard({ id, testMode, usernames, onChange }: { id: string; testMode: boolean; usernames: string[]; onChange: (mode: boolean) => void }) {
  const [mode, setMode] = useState(testMode);
  const [list, setList] = useState(usernames.map((u) => `@${u}`).join("\n"));
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [pending, start] = useTransition();
  const parsed = list.split(/[\s,;]+/).filter(Boolean);

  const save = (nextMode: boolean) =>
    start(async () => {
      const r = await updateTestMode(id, nextMode, parsed);
      setMsg({ ok: r.ok, text: r.message ?? "" });
      if (r.ok) {
        setMode(nextMode);
        onChange(nextMode);
      }
    });

  return (
    <div className={cn("space-y-3 rounded-lg border p-3", mode ? "border-warning/40 bg-warning/5" : "border-success/40 bg-success/5")}>
      <div className="flex items-center gap-2">
        {mode ? <ShieldCheck className="size-4 text-warning" /> : <Users className="size-4 text-success" />}
        <p className="text-sm font-semibold">{mode ? "Modo de teste" : "Respondendo a todos"}</p>
      </div>
      <p className="text-[11px] text-muted">
        {mode
          ? "Só as contas abaixo recebem respostas desta automação. Os demais são ignorados e aparecem nas execuções como “modo de teste”."
          : "Qualquer pessoa que acionar o gatilho recebe as respostas."}
      </p>
      <label className="block space-y-1">
        <span className="text-xs">Contas de teste (uma por linha)</span>
        <Textarea value={list} onChange={(e) => setList(e.target.value)} rows={3} placeholder="@sua_segunda_conta" className="font-mono text-xs" />
      </label>
      <div className="flex flex-wrap gap-2">
        {mode ? (
          <>
            <Button size="sm" variant="secondary" disabled={pending} onClick={() => save(true)}>Salvar lista</Button>
            <Button
              size="sm"
              disabled={pending}
              onClick={() => {
                if (confirm("Liberar para todos? A partir de agora qualquer pessoa que acionar o gatilho recebe as respostas.")) save(false);
              }}
            >
              Liberar para todos
            </Button>
          </>
        ) : (
          <Button size="sm" variant="secondary" disabled={pending} onClick={() => save(true)}>Voltar ao modo de teste</Button>
        )}
      </div>
      {msg && <p className={cn("text-xs", msg.ok ? "text-success" : "text-danger")}>{msg.text}</p>}
    </div>
  );
}
