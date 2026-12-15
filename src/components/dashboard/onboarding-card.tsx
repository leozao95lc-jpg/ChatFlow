import Link from "next/link";
import { Check, ChevronRight } from "lucide-react";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import type { OnboardingStep } from "@/lib/onboarding";

/** Checklist de início. Some sozinho quando todos os passos estão feitos (decidido pelo chamador). */
export function OnboardingCard({ steps }: { steps: OnboardingStep[] }) {
  const done = steps.filter((s) => s.done).length;
  const pct = Math.round((done / steps.length) * 100);

  return (
    <Card className="mb-4">
      <CardHeader>
        <CardTitle>Primeiros passos</CardTitle>
        <CardDescription>
          {done} de {steps.length} concluídos
        </CardDescription>
      </CardHeader>
      <CardContent>
        <div className="mb-4 h-1.5 overflow-hidden rounded-full bg-surface-3" aria-hidden>
          <div className="h-full rounded-full bg-gradient-to-r from-primary to-accent transition-all" style={{ width: `${pct}%` }} />
        </div>
        <ol className="divide-y">
          {steps.map((s) => (
            <li key={s.id} className="flex items-center gap-3 py-3 first:pt-0 last:pb-0">
              <span
                className={
                  s.done
                    ? "flex size-6 shrink-0 items-center justify-center rounded-full bg-success/20 text-success"
                    : "flex size-6 shrink-0 items-center justify-center rounded-full border text-xs text-muted"
                }
              >
                {s.done ? <Check className="size-3.5" /> : null}
              </span>
              <div className="min-w-0 flex-1">
                <p className={s.done ? "text-sm text-muted line-through" : "text-sm font-medium"}>{s.title}</p>
                {!s.done && <p className="text-xs text-muted">{s.description}</p>}
              </div>
              {!s.done && (
                <Link href={s.href} className="inline-flex items-center gap-0.5 text-xs text-primary hover:underline">
                  Abrir
                  <ChevronRight className="size-3.5" />
                </Link>
              )}
            </li>
          ))}
        </ol>
      </CardContent>
    </Card>
  );
}
