import { beforeEach, describe, expect, it, vi } from "vitest";

const rpcCalls: { p_code: string; p_count: boolean }[] = [];
vi.mock("@/lib/supabase/admin", () => ({
  createAdminClient: () => ({
    rpc: async (_n: string, args: { p_code: string; p_count: boolean }) => {
      rpcCalls.push(args);
      return { data: args.p_code === "AAAAAAAAAA" ? "https://destino.com/ebook" : null, error: null };
    },
  }),
}));
const { GET } = await import("./route");
const call = (code: string, ua = "Mozilla/5.0 (iPhone) Instagram 300.0") =>
  GET(new Request(`https://x/l/${code}`, { headers: { "user-agent": ua } }), { params: Promise.resolve({ code }) });

describe("clique no link rastreado", () => {
  beforeEach(() => (rpcCalls.length = 0));
  it("pessoa: conta e redireciona", async () => {
    const r = await call("AAAAAAAAAA");
    expect(r.status).toBe(302);
    expect(r.headers.get("location")).toBe("https://destino.com/ebook");
    expect(rpcCalls[0]).toEqual({ p_code: "AAAAAAAAAA", p_count: true });
  });
  it("robô de prévia do Instagram/Facebook: redireciona sem contar", async () => {
    const r = await call("AAAAAAAAAA", "facebookexternalhit/1.1 (+http://www.facebook.com/externalhit_uatext.php)");
    expect(r.status).toBe(302);
    expect(rpcCalls[0].p_count).toBe(false);
    await call("AAAAAAAAAA", "");
    expect(rpcCalls[1].p_count).toBe(false);
  });
  it("código inválido ou inexistente: 404 sem consultar nada indevido", async () => {
    expect((await call("../../etc")).status).toBe(404);
    expect(rpcCalls).toHaveLength(0);
    expect((await call("BBBBBBBBBB")).status).toBe(404);
  });
});
