import { createAdminClient } from "@/lib/supabase/admin";
import { isBotUserAgent, isLinkCode } from "@/lib/links";

export const dynamic = "force-dynamic";

/**
 * Clique num link enviado pelo ChatFlow: conta (se não for robô de prévia) e
 * redireciona para o destino. Público: quem clica não tem login.
 * Código desconhecido → 404 (não revela nada).
 */
export async function GET(req: Request, { params }: { params: Promise<{ code: string }> }) {
  const { code } = await params;
  if (!isLinkCode(code)) return notFound();

  const countIt = !isBotUserAgent(req.headers.get("user-agent")) && req.headers.get("purpose") !== "prefetch";
  const { data, error } = await createAdminClient().rpc("register_click", { p_code: code, p_count: countIt });
  if (error) {
    console.error("[link] falha ao registrar clique:", error.message);
    return notFound();
  }
  const target = typeof data === "string" ? data : null;
  if (!target || !/^https:\/\//.test(target)) return notFound();

  return new Response(null, {
    status: 302,
    headers: {
      location: target,
      "cache-control": "no-store",
      // Não repassa de onde veio (o código) para o site de destino.
      "referrer-policy": "no-referrer",
      "x-robots-tag": "noindex",
    },
  });
}

const notFound = () =>
  new Response("Link não encontrado.", { status: 404, headers: { "content-type": "text/plain; charset=utf-8", "cache-control": "no-store" } });
