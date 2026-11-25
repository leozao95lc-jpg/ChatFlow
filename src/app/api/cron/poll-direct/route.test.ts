import { beforeEach, describe, expect, it, vi } from "vitest";
import { GraphError } from "@/lib/meta/graph";

const updates: Record<string, unknown>[] = [];
const accounts = [
  { id: "acc-1", ig_user_id: "IG-1", username: "conta_ok", last_polled_at: null, account_credentials: { token_encrypted: "v1:x" } },
  { id: "acc-2", ig_user_id: "IG-2", username: "conta_expirada", last_polled_at: null, account_credentials: { token_encrypted: "v1:y" } },
  { id: "acc-3", ig_user_id: "IG-3", username: "conta_limitada", last_polled_at: null, account_credentials: { token_encrypted: "v1:z" } },
  {
    id: "acc-4", ig_user_id: "IG-4", username: "conta_pausada", last_polled_at: null,
    rate_limited_until: new Date(Date.now() + 600_000).toISOString(), account_credentials: { token_encrypted: "v1:w" },
  },
];

vi.mock("@/lib/supabase/admin", () => ({
  createAdminClient: () => ({
    rpc: async (name: string, args: { p_account: string }) => {
      if (name !== "mark_rate_limited") return { data: [], error: null };
      const until = new Date(Date.now() + 15 * 60_000).toISOString();
      updates.push({ id: args.p_account, rate_limited_until: until });
      return { data: until, error: null };
    },
    from: () => ({
      select: () => ({ eq: async () => ({ data: accounts, error: null }) }),
      update: (values: Record<string, unknown>) => ({
        eq: async (_col: string, id: string) => {
          updates.push({ id, ...values });
          return { error: null };
        },
      }),
    }),
  }),
}));
vi.mock("@/lib/crypto/token", () => ({ decryptToken: (v: string) => `plain-${v}` }));
vi.mock("@/lib/events/store", () => ({ storeEvents: vi.fn(async () => ({ stored: 1, duplicates: 0 })) }));
vi.mock("@/lib/meta/polling", async (orig) => ({
  ...(await orig<typeof import("@/lib/meta/polling")>()),
  pollDirect: vi.fn(async (igId: string) => {
    if (igId === "IG-2") throw new GraphError("Token expirado", 400, 190);
    if (igId === "IG-3") throw new GraphError("Application request limit reached", 400, 4);
    return { events: [], cursor: { "conv-1": "2026-11-19T21:00:00+0000" } };
  }),
}));

const { POST } = await import("./route");
const { skipReason } = await import("@/lib/meta/polling");
const SECRET = "s".repeat(40);
const call = (auth?: string) =>
  POST(new Request("http://localhost/api/cron/poll-direct", { method: "POST", headers: auth ? { authorization: auth } : {} }));

describe("rota /api/cron/poll-direct", () => {
  beforeEach(() => {
    updates.length = 0;
    process.env.CRON_SECRET = SECRET;
    process.env.DIRECT_AUTO_POLL = "on";
  });

  it("sem DIRECT_AUTO_POLL=on, não chama a Meta (só processa e roda o motor)", async () => {
    delete process.env.DIRECT_AUTO_POLL;
    const res = await call(`Bearer ${SECRET}`);
    const body = await res.json();
    expect(body).toMatchObject({ direct: "manual", accounts: 0, results: [] });
    expect(updates).toHaveLength(0);
  });

  it("exige o segredo", async () => {
    expect((await call()).status).toBe(401);
    expect((await call("Bearer errado")).status).toBe(401);
  });

  it("recusa segredo curto mesmo se informado", async () => {
    process.env.CRON_SECRET = "curto";
    expect((await call("Bearer curto")).status).toBe(401);
  });

  it("consulta cada conta; token inválido marca só aquela conta para reconexão", async () => {
    const res = await call(`Bearer ${SECRET}`);
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.results).toEqual([
      { account: "conta_ok", stored: 1, duplicates: 0 },
      { account: "conta_expirada", error: "Token expirado" },
      { account: "conta_limitada", error: "Application request limit reached", rateLimitedUntil: expect.any(String) },
      { account: "conta_pausada", skipped: expect.stringContaining("Limite de chamadas da Meta") },
    ]);
    expect(updates.find((u) => u.id === "acc-1")?.poll_cursor).toEqual({ "conv-1": "2026-11-19T21:00:00+0000" });
    expect(updates.find((u) => u.id === "acc-1")).toMatchObject({ last_error: null });
    expect(updates.find((u) => u.id === "acc-1")?.last_polled_at).toBeTruthy();
    expect(updates.find((u) => u.id === "acc-2")).toMatchObject({ status: "error", last_error: "Token expirado" });
    expect(updates.find((u) => u.id === "acc-2")).not.toHaveProperty("last_polled_at");
    // Limite da Meta: pausa a conta (sem marcar para reconexão) e não chama de novo.
    const limited = updates.find((u) => u.id === "acc-3")!;
    expect(limited).not.toHaveProperty("status");
    expect(new Date(limited.rate_limited_until as string).getTime()).toBeGreaterThan(Date.now() + 14 * 60_000);
    expect(updates.find((u) => u.id === "acc-4")).toBeUndefined();
  });

  it("com a cota alta, consulta a cada 3 min", () => {
    const now = new Date("2026-11-19T21:00:00Z");
    const acc = { id: "a", ig_user_id: "I", username: "u", account_credentials: null, meta_usage_pct: 80 };
    expect(skipReason({ ...acc, last_polled_at: "2026-11-19T20:59:00Z" }, now)).toMatch(/80%/);
    expect(skipReason({ ...acc, last_polled_at: "2026-11-19T20:56:00Z" }, now)).toBeNull();
    expect(skipReason({ ...acc, meta_usage_pct: 40, last_polled_at: "2026-11-19T20:59:00Z" }, now)).toBeNull();
  });
});
