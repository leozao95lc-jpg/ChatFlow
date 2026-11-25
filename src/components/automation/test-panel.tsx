"use client";

import { useState } from "react";
import { FlaskConical, Play, RotateCcw, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Field, Input } from "@/components/ui/input";
import { simulate, type SimResult } from "@/lib/automation/simulate";
import type { FlowGraph, TriggerConfig } from "@/lib/automation/types";
import { cn } from "@/lib/utils";

const toneClass = {
  info: "border-border text-muted",
  send: "border-primary/40 bg-primary/10",
  branch: "border-accent/40 bg-accent/10",
  end: "border-success/40 bg-success/10 text-success",
  warn: "border-warning/40 bg-warning/10 text-warning",
} as const;

/** Simula o fluxo do editor (mesmo sem salvar). Nada é enviado. */
export function TestPanel({ graph, onClose, onHighlight }: { graph: FlowGraph; onClose: () => void; onHighlight: (key: string | null) => void }) {
  const event = (graph.nodes.find((n) => n.type === "trigger")?.config as TriggerConfig | undefined)?.event ?? "comment";
  const [input, setInput] = useState(event === "comment" ? "Quero!" : "Oi, quero saber mais");
  const [tags, setTags] = useState("");
  const [choices, setChoices] = useState<Record<string, string>>({});
  const [result, setResult] = useState<SimResult | null>(null);

  const run = (c: Record<string, string>) => {
    setChoices(c);
    setResult(simulate(graph, input, { tags: tags.split(",").map((t) => t.trim()).filter(Boolean), status: "new", source: event }, c));
  };

  return (
    <div className="flex h-full flex-col">
      <div className="flex items-center gap-2 border-b px-4 py-3">
        <FlaskConical className="size-4 text-warning" />
        <p className="flex-1 text-sm font-semibold">Testar fluxo</p>
        <Button variant="ghost" size="icon" aria-label="Fechar teste" onClick={() => { onHighlight(null); onClose(); }}>
          <X />
        </Button>
      </div>
      <div className="flex-1 space-y-4 overflow-y-auto p-4">
        <p className="rounded-lg border border-warning/30 bg-warning/10 p-3 text-xs text-warning">
          Simulação: nada é enviado ao Instagram. Usa o fluxo como está no editor, mesmo sem salvar.
        </p>
        <Field label={event === "comment" ? "Texto do comentário" : "Mensagem recebida"}>
          <Input value={input} onChange={(e) => setInput(e.target.value)} />
        </Field>
        <Field label="Etiquetas do contato de teste" hint="Separadas por vírgula. Usadas pelos blocos de Condição.">
          <Input value={tags} onChange={(e) => setTags(e.target.value)} placeholder="ex.: lead, vip" />
        </Field>
        <div className="flex gap-2">
          <Button size="sm" onClick={() => run({})}>
            <Play /> Simular
          </Button>
          {result && (
            <Button size="sm" variant="ghost" onClick={() => { setResult(null); setChoices({}); onHighlight(null); }}>
              <RotateCcw /> Limpar
            </Button>
          )}
        </div>

        {result && (
          <ol className="space-y-2">
            {result.steps.map((s, i) => (
              <li
                key={i}
                onMouseEnter={() => onHighlight(s.nodeKey || null)}
                onMouseLeave={() => onHighlight(null)}
                className={cn("whitespace-pre-wrap break-words rounded-lg border px-3 py-2 text-xs", toneClass[s.tone])}
              >
                {s.text}
              </li>
            ))}
            {result.pending && (
              <li className="rounded-lg border border-dashed p-3">
                <p className="mb-2 text-xs font-medium">{result.pending.question}</p>
                <div className="flex flex-wrap gap-1.5">
                  {result.pending.options.map((o) => (
                    <Button key={o.handle} size="sm" variant="secondary" onClick={() => run({ ...choices, [result.pending!.nodeKey]: o.handle })}>
                      {o.label}
                    </Button>
                  ))}
                </div>
              </li>
            )}
          </ol>
        )}
      </div>
    </div>
  );
}
