import { timingSafeEqual } from "node:crypto";
import { createAdminClient } from "@/lib/supabase/admin";
import { overallLevel } from "@/lib/health";
import { loadHealth } from "@/lib/health-data";

export const dynamic = "force-dynamic";

function authorized(req: Request): boolean {
  const secret = process.env.CRON_SECRET ?? "";
  const got = req.headers.get("authorization") ?? "";
  const want = `Bearer ${secret}`;
  return secret.length >= 32 && got.length === want.length && timingSafeEqual(Buffer.from(got), Buffer.from(want));
}

/**
 * Saúde de todos os espaços de trabalho, para o alerta automático (GitHub Actions
 * a cada 30 min). Responde 200 com { level }; quem chama decide alertar.
 * Só nível e títulos das verificações: nenhum dado de contato.
 */
export async function GET(req: Request) {
  if (!authorized(req)) return new Response("Não autorizado", { status: 401 });
  const db = createAdminClient();
  const { data: workspaces, error } = await db.from("workspaces").select("id, name");
  if (error) return Response.json({ level: "danger", error: "Banco indisponível" }, { status: 200 });

  const results = [];
  for (const w of workspaces ?? []) {
    try {
      const { checks } = await loadHealth(db, w.id as string);
      // Espaço sem conta conectada (ex.: cadastro novo) não é problema do sistema.
      const relevant = checks.filter((c) => c.id !== "account");
      results.push({
        workspace: w.name,
        level: overallLevel(relevant),
        problems: relevant.filter((c) => c.level !== "ok").map((c) => `${c.label}: ${c.detail}`),
      });
    } catch (err) {
      results.push({ workspace: w.name, level: "danger" as const, problems: [err instanceof Error ? err.message : "Falha ao ler"] });
    }
  }
  return Response.json({ level: overallLevel(results.map((r) => ({ id: "", label: "", detail: "", level: r.level }))), workspaces: results });
}
