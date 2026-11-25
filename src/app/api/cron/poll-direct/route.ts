import { timingSafeEqual } from "node:crypto";
import { createAdminClient } from "@/lib/supabase/admin";
import { directAutoPoll, pollAccount, POLL_ACCOUNT_COLUMNS, type PollAccountRow } from "@/lib/meta/poll-account";
import { processPendingEvents } from "@/lib/events/store";
import { runEngine } from "@/lib/engine/run";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 60;

/**
 * Chamada pelo agendador (pg_cron no Supabase) a cada minuto, com
 * "Authorization: Bearer <CRON_SECRET>":
 * - processa eventos pendentes (comentários do webhook que ficaram para trás);
 * - roda o motor (retoma esperas e envios adiados pelo limite da Meta);
 * - consulta o Direct SÓ se DIRECT_AUTO_POLL=on (desligado por padrão: a cota
 *   do app na Meta não comporta). Sem ela, o Direct é buscado pelo botão
 *   "Buscar Direct agora" na caixa de entrada.
 */
function authorized(req: Request): boolean {
  const secret = process.env.CRON_SECRET;
  if (!secret || secret.length < 32) return false;
  const got = Buffer.from(req.headers.get("authorization") ?? "");
  const want = Buffer.from(`Bearer ${secret}`);
  return got.length === want.length && timingSafeEqual(got, want);
}

export async function POST(req: Request) {
  if (!authorized(req)) return new Response("Não autorizado", { status: 401 });

  const db = createAdminClient();
  const results = [];
  if (directAutoPoll()) {
    const { data, error } = await db.from("connected_accounts").select(POLL_ACCOUNT_COLUMNS).eq("status", "active");
    if (error) return Response.json({ error: error.message }, { status: 500 });
    for (const acc of (data ?? []) as unknown as PollAccountRow[]) results.push(await pollAccount(db, acc));
  }
  // Processa tudo que estiver pendente, inclusive eventos do webhook que
  // tenham ficado para trás.
  let processing: unknown;
  try {
    processing = await processPendingEvents(db, 500);
  } catch (err) {
    processing = { error: err instanceof Error ? err.message : String(err) };
  }
  // Motor: automações para os eventos novos e retomada das esperas vencidas.
  let engine: unknown;
  try {
    engine = await runEngine();
  } catch (err) {
    engine = { error: err instanceof Error ? err.message : String(err) };
  }
  return Response.json({ direct: directAutoPoll() ? "automático" : "manual", accounts: results.length, results, processing, engine });
}
