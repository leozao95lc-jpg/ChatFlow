import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import { decryptToken } from "@/lib/crypto/token";
import { GraphError, graphGet } from "@/lib/meta/graph";
import { markRateLimited } from "@/lib/meta/poll-account";

/** Publicações atualizadas no máximo a cada 6 h: 1 chamada à Meta por conta. */
export const MEDIA_REFRESH_MS = 6 * 3600_000;

type GraphMedia = {
  id: string;
  caption?: string;
  media_type?: string;
  media_product_type?: string;
  permalink?: string;
  thumbnail_url?: string;
  media_url?: string;
  timestamp?: string;
};

export const mediaKind = (m: { media_type?: string | null; media_product_type?: string | null }) =>
  m.media_product_type === "REELS" ? "Reel" : m.media_type === "CAROUSEL_ALBUM" ? "Carrossel" : m.media_type === "VIDEO" ? "Vídeo" : "Post";

/**
 * Atualiza o cache de publicações das contas do espaço de trabalho, se estiver
 * velho. Nunca derruba a página: falhou, o relatório mostra o que já tem.
 * As imagens da Meta expiram em alguns dias; por isso o cache é renovado.
 */
export async function refreshMediaCache(admin: SupabaseClient, workspaceId: string): Promise<{ refreshed: number; note: string | null }> {
  const { data: accounts } = await admin
    .from("connected_accounts")
    .select("id, ig_user_id, rate_limited_until, account_credentials(token_encrypted)")
    .eq("workspace_id", workspaceId)
    .eq("status", "active");
  let refreshed = 0;
  let note: string | null = null;

  for (const acc of (accounts ?? []) as unknown as {
    id: string;
    ig_user_id: string;
    rate_limited_until: string | null;
    account_credentials: { token_encrypted: string } | null;
  }[]) {
    if (acc.rate_limited_until && new Date(acc.rate_limited_until) > new Date()) {
      note = "Imagens das publicações não atualizadas: a Meta está limitando as chamadas.";
      continue;
    }
    const { data: newest } = await admin
      .from("instagram_media")
      .select("fetched_at")
      .eq("account_id", acc.id)
      .order("fetched_at", { ascending: false })
      .limit(1)
      .maybeSingle();
    if (newest && Date.now() - new Date(newest.fetched_at as string).getTime() < MEDIA_REFRESH_MS) continue;
    if (!acc.account_credentials) continue;

    try {
      const token = decryptToken(acc.account_credentials.token_encrypted);
      const r = await graphGet<{ data?: GraphMedia[] }>(
        `/${acc.ig_user_id}/media`,
        token,
        { fields: "id,caption,media_type,media_product_type,permalink,thumbnail_url,media_url,timestamp", limit: "50" },
        fetch,
        10_000,
      );
      const now = new Date().toISOString();
      const rows = (r.data ?? []).map((m) => ({
        account_id: acc.id,
        media_id: m.id,
        workspace_id: workspaceId,
        caption: (m.caption ?? "").slice(0, 500),
        media_type: mediaKind(m),
        permalink: m.permalink ?? null,
        thumbnail_url: m.thumbnail_url ?? (m.media_type === "IMAGE" || m.media_type === "CAROUSEL_ALBUM" ? m.media_url ?? null : null),
        posted_at: m.timestamp ?? null,
        fetched_at: now,
      }));
      if (rows.length) {
        const { error } = await admin.from("instagram_media").upsert(rows, { onConflict: "account_id,media_id" });
        if (error) throw new Error(error.message);
        refreshed += rows.length;
      }
    } catch (err) {
      if (err instanceof GraphError && err.isRateLimit) await markRateLimited(admin, acc.id, err);
      console.error("[relatorio] publicações:", err instanceof Error ? err.message : err);
      note = "Não foi possível atualizar as publicações agora; mostrando as últimas salvas.";
    }
  }
  return { refreshed, note };
}
