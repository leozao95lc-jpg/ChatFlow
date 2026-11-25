import { ExternalLink, ImageOff } from "lucide-react";
import { EmptyState } from "@/components/shared/empty-state";
import { pct } from "@/lib/metrics";
import { clickRate, type Funnel, type MediaRow } from "@/lib/reports";
import { formatDateTime, formatNumber } from "@/lib/utils";

export const pctOrDash = (v: number | null) => (v == null ? "—" : `${(v * 100).toFixed(1).replace(".", ",")}%`);

export function FunnelChart({ f }: { f: Funnel }) {
  const steps = [
    { label: "Comentários recebidos", value: f.comments, hint: "Todos os comentários nas publicações" },
    { label: "Pedidos", value: f.requests, hint: "Comentários com a palavra-chave" },
    { label: "Links enviados", value: f.sent, hint: "A Meta aceitou a mensagem" },
    { label: "Pessoas que clicaram", value: f.clicked, hint: `Sobre ${formatNumber(f.tracked)} envios rastreados` },
  ];
  const max = Math.max(1, ...steps.map((s) => s.value));
  return (
    <ol className="space-y-3">
      {steps.map((s, i) => {
        const prev = i > 0 ? (i === 3 ? f.tracked : steps[i - 1].value) : null;
        return (
          <li key={s.label}>
            <div className="mb-1 flex items-baseline justify-between gap-3 text-sm">
              <span className="font-medium">{s.label}</span>
              <span className="flex items-baseline gap-2">
                {prev != null && <span className="text-xs text-muted">{pct(s.value, prev)} da etapa anterior</span>}
                <span className="text-lg font-semibold tabular-nums">{formatNumber(s.value)}</span>
              </span>
            </div>
            <div className="h-3 overflow-hidden rounded-full bg-surface-2">
              <div className="h-full rounded-full bg-primary transition-all" style={{ width: `${Math.max(s.value ? 2 : 0, (s.value / max) * 100)}%`, opacity: 1 - i * 0.18 }} />
            </div>
            <p className="mt-0.5 text-[11px] text-muted">{s.hint}</p>
          </li>
        );
      })}
    </ol>
  );
}


export function MediaRanking({ rows }: { rows: MediaRow[] }) {
  const r = { mediaRows: rows };
  return (
    <>
          {!r.mediaRows.length ? (
            <EmptyState title="Nenhum comentário em publicações no período" />
          ) : (
            <ul className="divide-y">
              {r.mediaRows.map((p, i) => {
                const rate = clickRate(p);
                return (
                  <li key={p.mediaId} className="flex flex-wrap items-center gap-4 py-3 first:pt-0 last:pb-0">
                    <span className="w-5 shrink-0 text-center text-xs font-semibold tabular-nums text-muted">{i + 1}</span>
                    {p.thumbnail ? (
                      // Imagem do CDN da Meta (expira; o cache renova a cada 6 h).
                      // eslint-disable-next-line @next/next/no-img-element
                      <img src={p.thumbnail} alt="" referrerPolicy="no-referrer" loading="lazy" className="size-14 shrink-0 rounded-lg object-cover" />
                    ) : (
                      <span className="flex size-14 shrink-0 items-center justify-center rounded-lg bg-surface-2 text-muted">
                        <ImageOff className="size-5" />
                      </span>
                    )}
                    <div className="min-w-0 flex-1">
                      <p className="truncate text-sm font-medium">{p.caption?.trim() || "Publicação sem legenda"}</p>
                      <p className="mt-0.5 flex flex-wrap items-center gap-x-2 text-xs text-muted">
                        <span>{p.mediaType ?? "Publicação"}</span>
                        {p.postedAt && <span>· publicada {formatDateTime(p.postedAt)}</span>}
                        {p.permalink && (
                          <a href={p.permalink} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-0.5 hover:text-primary">
                            · ver no Instagram <ExternalLink className="size-3" />
                          </a>
                        )}
                      </p>
                    </div>
                    <dl className="grid w-full shrink-0 grid-cols-4 gap-3 text-right text-xs sm:w-auto">
                      {[
                        ["Comentários", formatNumber(p.comments)],
                        ["Pedidos", formatNumber(p.requests)],
                        ["Enviados", formatNumber(p.sent)],
                        ["Clicaram", `${formatNumber(p.clicked)}${rate != null ? ` · ${pctOrDash(rate)}` : ""}`],
                      ].map(([label, value]) => (
                        <div key={label} className="sm:w-20">
                          <dt className="text-muted">{label}</dt>
                          <dd className="mt-0.5 text-sm font-semibold tabular-nums">{value}</dd>
                        </div>
                      ))}
                    </dl>
                  </li>
                );
              })}
            </ul>
          )}
    </>
  );
}
