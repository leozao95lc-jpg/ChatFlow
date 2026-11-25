import { timingSafeEqual } from "node:crypto";
import { after } from "next/server";
import { runEngine } from "@/lib/engine/run";
import { verifyMetaSignature } from "@/lib/meta/signature";
import { parseWebhookPayload } from "@/lib/meta/webhook-events";
import { processPendingEvents, storeEvents } from "@/lib/events/store";
import { createAdminClient } from "@/lib/supabase/admin";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const MAX_BODY = 1_000_000;

const safeEqual = (a: string, b: string) => {
  const x = Buffer.from(a);
  const y = Buffer.from(b);
  return x.length === y.length && timingSafeEqual(x, y);
};

/** Verificação do webhook: a Meta chama ao salvar a URL no painel. */
export async function GET(req: Request) {
  const expected = process.env.META_WEBHOOK_VERIFY_TOKEN;
  if (!expected) return new Response("META_WEBHOOK_VERIFY_TOKEN não configurado", { status: 503 });

  const p = new URL(req.url).searchParams;
  const token = p.get("hub.verify_token") ?? "";
  const challenge = p.get("hub.challenge");

  if (p.get("hub.mode") === "subscribe" && challenge && safeEqual(token, expected)) {
    return new Response(challenge, { status: 200, headers: { "content-type": "text/plain" } });
  }
  return new Response("Verificação recusada", { status: 403 });
}

/** Recebimento de eventos. Só aceita corpo com assinatura válida. */
export async function POST(req: Request) {
  const secret = process.env.INSTAGRAM_APP_SECRET;
  if (!secret) return new Response("INSTAGRAM_APP_SECRET não configurado", { status: 503 });

  // Eventos da Meta têm poucos KB; corpo enorme é abuso.
  if (Number(req.headers.get("content-length") ?? 0) > MAX_BODY) return new Response("Corpo grande demais", { status: 413 });
  const raw = await req.text();
  if (raw.length > MAX_BODY) return new Response("Corpo grande demais", { status: 413 });
  if (!verifyMetaSignature(raw, req.headers.get("x-hub-signature-256"), secret)) {
    console.warn("[webhook meta] assinatura inválida recusada");
    return new Response("Assinatura inválida", { status: 401 });
  }

  let payload: unknown;
  try {
    payload = JSON.parse(raw);
  } catch {
    return new Response("JSON inválido", { status: 400 });
  }

  const events = parseWebhookPayload(payload);
  try {
    const { stored, duplicates } = await storeEvents(createAdminClient(), events, "webhook");
    // Sem texto de mensagem no log: só metadados.
    console.log(`[webhook meta] ${stored} novo(s), ${duplicates} repetido(s): ${events.map((e) => e.field).join(", ") || "nenhum"}`);
  } catch (err) {
    // 500 faz a Meta reenviar o evento mais tarde, em vez de perdê-lo.
    console.error("[webhook meta] falha ao gravar:", err instanceof Error ? err.message : err);
    return new Response("Erro ao registrar evento", { status: 500 });
  }
  // O evento já está salvo. Processamento e automações rodam DEPOIS de responder,
  // para a Meta receber o 200 na hora. Se algo falhar, a próxima rodada (webhook
  // ou consulta periódica) retoma: eventos e execuções têm chave única.
  after(async () => {
    try {
      await processPendingEvents(createAdminClient());
      const s = await runEngine();
      if (s.events || s.resumed) console.log("[motor]", JSON.stringify(s));
    } catch (err) {
      console.error("[webhook meta] processamento adiado:", err instanceof Error ? err.message : err);
    }
  });
  return new Response("EVENT_RECEIVED", { status: 200 });
}
