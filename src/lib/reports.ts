import type { SupabaseClient } from "@supabase/supabase-js";

export type MediaRow = {
  mediaId: string;
  comments: number;
  requests: number;
  sent: number;
  /** Envios com link rastreado (base da taxa de clique). */
  tracked: number;
  clicked: number;
  lastRequestAt: string | null;
  caption: string | null;
  mediaType: string | null;
  permalink: string | null;
  thumbnail: string | null;
  postedAt: string | null;
};

export type AutomationRow = { id: string; name: string; requests: number; sent: number; tracked: number; clicked: number; failed: number };

export type Funnel = { comments: number; requests: number; sent: number; tracked: number; clicked: number };

export const REPORT_PERIODS = [7, 30, 90] as const;
export const parsePeriod = (v: string | undefined) => (REPORT_PERIODS as readonly number[]).includes(Number(v)) ? Number(v) : 30;

const n = (v: unknown) => Number(v ?? 0) || 0;

export async function loadReports(db: SupabaseClient, workspaceId: string, days: number) {
  const [media, autos, cache] = await Promise.all([
    db.rpc("media_report", { ws: workspaceId, days }),
    db.rpc("automation_report", { ws: workspaceId, days }),
    db.from("instagram_media").select("media_id, caption, media_type, permalink, thumbnail_url, posted_at").eq("workspace_id", workspaceId),
  ]);
  const err = media.error ?? autos.error ?? cache.error;
  if (err) throw new Error(`Falha ao montar o relatório: ${err.message}`);

  const info = new Map((cache.data ?? []).map((m) => [m.media_id as string, m]));
  const mediaRows: MediaRow[] = ((media.data ?? []) as Record<string, unknown>[]).map((r) => {
    const i = info.get(r.media_id as string);
    return {
      mediaId: r.media_id as string,
      comments: n(r.comments),
      requests: n(r.requests),
      sent: n(r.sent),
      tracked: n(r.tracked),
      clicked: n(r.clicked),
      lastRequestAt: (r.last_request_at as string | null) ?? null,
      caption: (i?.caption as string | null) ?? null,
      mediaType: (i?.media_type as string | null) ?? null,
      permalink: (i?.permalink as string | null) ?? null,
      thumbnail: (i?.thumbnail_url as string | null) ?? null,
      postedAt: (i?.posted_at as string | null) ?? null,
    };
  });
  const automationRows: AutomationRow[] = ((autos.data ?? []) as Record<string, unknown>[])
    .map((r) => ({
      id: r.automation_id as string,
      name: r.name as string,
      requests: n(r.requests),
      sent: n(r.sent),
      tracked: n(r.tracked),
      clicked: n(r.clicked),
      failed: n(r.failed),
    }))
    .filter((r) => r.requests > 0);

  return { mediaRows, automationRows, funnel: funnelOf(mediaRows) };
}

/** Totais do funil a partir das linhas por publicação. */
export function funnelOf(rows: Pick<MediaRow, "comments" | "requests" | "sent" | "tracked" | "clicked">[]): Funnel {
  return rows.reduce(
    (f, r) => ({
      comments: f.comments + r.comments,
      requests: f.requests + r.requests,
      sent: f.sent + r.sent,
      tracked: f.tracked + r.tracked,
      clicked: f.clicked + r.clicked,
    }),
    { comments: 0, requests: 0, sent: 0, tracked: 0, clicked: 0 },
  );
}

/** Taxa de clique honesta: só sobre envios rastreados (links antigos não contam). */
export const clickRate = (r: { tracked: number; clicked: number }) => (r.tracked ? r.clicked / r.tracked : null);
