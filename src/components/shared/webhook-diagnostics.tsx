import { Webhook } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { EmptyState } from "@/components/shared/empty-state";
import { AutoRefresh } from "@/components/shared/auto-refresh";
import { formatDateTime } from "@/lib/utils";

export type EventRow = {
  id: string;
  source: "webhook" | "polling";
  kind: string;
  field: string;
  is_echo: boolean;
  status: string;
  sender_ig_id: string | null;
  payload: { text?: string | null; sender_username?: string | null } | null;
  received_at: string;
};

const kindLabel: Record<string, string> = { comentario: "Comentário", mensagem: "Mensagem" };
const kindVariant: Record<string, "accent" | "primary" | "neutral"> = { comentario: "accent", mensagem: "primary" };

/** Eventos recebidos do Instagram, lidos do banco (somente do workspace do usuário). */
export function WebhookDiagnostics({ events }: { events: EventRow[] }) {
  return (
    <Card className="mt-4">
      <AutoRefresh seconds={10} />
      <CardHeader>
        <CardTitle className="flex items-center gap-2">
          <Webhook className="size-4 text-accent" /> Eventos recebidos
        </CardTitle>
        <CardDescription>
          Últimos 30 eventos gravados, por webhook (tempo real) ou por consulta periódica do Direct. Atualiza a cada 10
          segundos.
        </CardDescription>
      </CardHeader>
      <CardContent>
        {events.length === 0 ? (
          <EmptyState title="Nenhum evento recebido ainda">
            Comentários chegam pelo webhook; mensagens do Direct, pela consulta periódica.
          </EmptyState>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[680px] text-sm">
              <thead>
                <tr className="border-b text-left text-xs text-muted">
                  <th className="py-2 pr-4 font-medium">Tipo</th>
                  <th className="py-2 pr-4 font-medium">Origem</th>
                  <th className="py-2 pr-4 font-medium">Remetente</th>
                  <th className="py-2 pr-4 font-medium">Texto</th>
                  <th className="py-2 text-right font-medium">Recebido</th>
                </tr>
              </thead>
              <tbody className="divide-y">
                {events.map((e) => (
                  <tr key={e.id}>
                    <td className="py-2 pr-4">
                      <Badge variant={kindVariant[e.kind] ?? "neutral"}>{kindLabel[e.kind] ?? e.field}</Badge>
                      {e.is_echo && <Badge className="ml-1.5">enviada pela conta</Badge>}
                    </td>
                    <td className="py-2 pr-4 text-xs text-muted">{e.source === "webhook" ? "Webhook" : "Consulta"}</td>
                    <td className="py-2 pr-4 font-mono text-xs">
                      {e.payload?.sender_username ? `@${e.payload.sender_username}` : (e.sender_ig_id ?? "—")}
                    </td>
                    <td className="max-w-xs truncate py-2 pr-4 text-muted">{e.payload?.text ?? "—"}</td>
                    <td className="py-2 text-right text-xs text-muted tabular-nums">{formatDateTime(e.received_at)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </CardContent>
    </Card>
  );
}
