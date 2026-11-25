"use client";

import { useState, useTransition } from "react";
import { ImageIcon } from "lucide-react";
import { listRecentMedia, type MediaItem } from "@/app/(app)/automacoes/actions";
import { Button } from "@/components/ui/button";
import { cn, formatDate } from "@/lib/utils";

/** Escolha das publicações em que o gatilho de comentário vale. Nenhuma = todas. */
export function MediaPicker({ accountId, selected, onChange }: { accountId: string | null; selected: string[]; onChange: (ids: string[]) => void }) {
  const [items, setItems] = useState<MediaItem[] | null>(null);
  const [msg, setMsg] = useState<string | null>(null);
  const [pending, start] = useTransition();
  const toggle = (id: string) => onChange(selected.includes(id) ? selected.filter((x) => x !== id) : [...selected, id]);

  return (
    <div className="space-y-2">
      <div className="flex items-center justify-between gap-2">
        <span className="text-xs">
          {selected.length ? `${selected.length} publicação(ões) escolhida(s)` : <strong>Todas as publicações e Reels</strong>}
        </span>
        {selected.length > 0 && (
          <button type="button" className="text-[11px] text-accent hover:underline" onClick={() => onChange([])}>
            Voltar para todas
          </button>
        )}
      </div>
      <Button
        type="button"
        variant="secondary"
        size="sm"
        disabled={pending}
        onClick={() =>
          start(async () => {
            const r = await listRecentMedia(accountId);
            setItems(r.items);
            setMsg(r.message);
          })
        }
      >
        <ImageIcon /> {pending ? "Buscando…" : items ? "Atualizar lista" : "Escolher publicações"}
      </Button>
      {msg && <p className="text-xs text-danger">{msg}</p>}
      {items && (
        <ul className="max-h-72 space-y-1 overflow-y-auto">
          {items.length === 0 && <li className="text-xs text-muted">Nenhuma publicação encontrada.</li>}
          {items.map((m) => (
            <li key={m.id}>
              <label className={cn("flex cursor-pointer items-center gap-2 rounded-lg border p-1.5 text-xs", selected.includes(m.id) ? "border-primary bg-primary/10" : "hover:bg-surface-2")}>
                <input type="checkbox" checked={selected.includes(m.id)} onChange={() => toggle(m.id)} className="accent-[var(--primary)]" />
                {m.thumbnail ? (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img src={m.thumbnail} alt="" className="size-10 shrink-0 rounded object-cover" />
                ) : (
                  <span className="flex size-10 shrink-0 items-center justify-center rounded bg-surface-3 text-[10px] text-muted">{m.type}</span>
                )}
                <span className="min-w-0">
                  <span className="block truncate">{m.caption || "(sem legenda)"}</span>
                  <span className="text-[10px] text-muted">{m.type} · {formatDate(m.timestamp)}</span>
                </span>
              </label>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
