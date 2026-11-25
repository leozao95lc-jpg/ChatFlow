/**
 * Chamadas à Graph API da Meta (configuração "API setup with Unified login":
 * token de usuário do sistema em graph.facebook.com, endereçado pelo ID da conta).
 */

export const GRAPH_VERSION = "v25.0";
const BASE = `https://graph.facebook.com/${GRAPH_VERSION}`;

/**
 * Uso da cota de chamadas informado pela Meta nos cabeçalhos de cada resposta
 * (X-App-Usage e X-Business-Use-Case-Usage), em % e com o tempo estimado para
 * liberar quando estoura. A consulta do Direct, os envios e as respostas usam a
 * mesma cota.
 */
export type MetaUsage = { pct: number; regainMinutes: number };

export function parseUsage(headers: Headers): MetaUsage | null {
  let pct = -1;
  let regain = 0;
  const take = (o: Record<string, unknown>) => {
    for (const k of ["call_count", "total_cputime", "total_time"]) {
      const v = Number(o[k]);
      if (Number.isFinite(v)) pct = Math.max(pct, v);
    }
    const r = Number(o.estimated_time_to_regain_access);
    if (Number.isFinite(r)) regain = Math.max(regain, r);
  };
  try {
    const app = headers.get("x-app-usage");
    if (app) take(JSON.parse(app));
    const buc = headers.get("x-business-use-case-usage");
    if (buc) for (const list of Object.values(JSON.parse(buc) as Record<string, unknown>)) {
      if (Array.isArray(list)) for (const o of list) if (o && typeof o === "object") take(o as Record<string, unknown>);
    }
  } catch {
    return null; // cabeçalho malformado: sem informação, nunca derruba a chamada
  }
  return pct < 0 ? null : { pct: Math.round(pct), regainMinutes: regain };
}

/** Último uso visto nesta execução do servidor (lido pela consulta periódica). */
let lastUsage: MetaUsage | null = null;
export const takeLastUsage = () => {
  const u = lastUsage;
  lastUsage = null;
  return u;
};

/** Códigos de limite de chamadas da Meta (app, usuário, página, Instagram). */
const RATE_LIMIT_CODES = new Set([4, 17, 32, 613, 80002, 80006]);

export class GraphError extends Error {
  constructor(
    message: string,
    readonly status: number,
    readonly code?: number,
    readonly subcode?: number,
    readonly usage: MetaUsage | null = null,
  ) {
    super(message);
    this.name = "GraphError";
  }
  /** Limite de chamadas: nada foi feito; tentar de novo depois, sem insistir. */
  get isRateLimit() {
    return this.status === 429 || (this.code !== undefined && RATE_LIMIT_CODES.has(this.code));
  }
  /** Quanto esperar antes de chamar a Meta de novo (mínimo 15 min, máximo 2 h). */
  get retryAfterMinutes() {
    return Math.min(120, Math.max(15, this.usage?.regainMinutes ?? 0));
  }
  /** Fora da janela de mensagens: a Meta usa o código 10 com este subcódigo. */
  get isOutsideWindow() {
    return this.subcode === 2534022;
  }
  /** Token expirado, revogado ou sem permissão: exige reconectar a conta. */
  get isAuthError() {
    if (this.isOutsideWindow) return false;
    return this.code === 190 || this.code === 10 || this.code === 200;
  }
}

export async function graphGet<T>(
  path: string,
  token: string,
  params: Record<string, string> = {},
  fetchImpl: typeof fetch = fetch,
  timeoutMs = 15_000,
): Promise<T> {
  const url = new URL(`${BASE}${path}`);
  for (const [k, v] of Object.entries(params)) url.searchParams.set(k, v);
  const res = await fetchImpl(url, {
    headers: { authorization: `Bearer ${token}` },
    signal: AbortSignal.timeout(timeoutMs),
    cache: "no-store",
  });
  return readGraph<T>(res);
}

export async function graphPost<T>(
  path: string,
  token: string,
  body: unknown,
  fetchImpl: typeof fetch = fetch,
  timeoutMs = 20_000,
): Promise<T> {
  const res = await fetchImpl(new URL(`${BASE}${path}`), {
    method: "POST",
    headers: { authorization: `Bearer ${token}`, "content-type": "application/json" },
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(timeoutMs),
    cache: "no-store",
  });
  return readGraph<T>(res);
}

async function readGraph<T>(res: Response): Promise<T> {
  const usage = parseUsage(res.headers);
  if (usage) lastUsage = usage;
  const json = (await res.json().catch(() => ({}))) as { error?: { message?: string; code?: number; error_subcode?: number } };
  if (!res.ok || json.error) {
    const e = json.error ?? {};
    throw new GraphError(e.message ?? `HTTP ${res.status}`, res.status, e.code, e.error_subcode, usage);
  }
  return json as T;
}
