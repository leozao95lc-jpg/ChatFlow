import { beforeEach, describe, expect, it, vi } from "vitest";

const SECRET = "s".repeat(40);
let healthByWs: Record<string, { level: string; id: string }[]> = {};
vi.mock("@/lib/supabase/admin", () => ({
  createAdminClient: () => ({
    from: () => ({ select: async () => ({ data: [{ id: "W1", name: "Equipe" }, { id: "W2", name: "Novo cliente" }], error: null }) }),
  }),
}));
vi.mock("@/lib/health-data", () => ({
  loadHealth: async (_db: unknown, ws: string) => ({
    checks: (healthByWs[ws] ?? []).map((c) => ({ ...c, label: c.id, detail: "detalhe" })),
  }),
}));
const { GET } = await import("./route");
const call = (auth?: string) => GET(new Request("https://x/api/health", { headers: auth ? { authorization: auth } : {} }));

describe("alerta de saúde", () => {
  beforeEach(() => {
    process.env.CRON_SECRET = SECRET;
    healthByWs = { W1: [{ id: "events", level: "ok" }], W2: [{ id: "account", level: "danger" }] };
  });
  it("exige o segredo", async () => {
    expect((await call()).status).toBe(401);
    expect((await call("Bearer errado")).status).toBe(401);
  });
  it("cliente novo sem conta conectada não dispara alerta", async () => {
    const body = await (await call(`Bearer ${SECRET}`)).json();
    expect(body.level).toBe("ok");
  });
  it("problema real em qualquer espaço deixa vermelho e diz qual", async () => {
    healthByWs.W1 = [{ id: "breaker", level: "danger" }];
    const body = await (await call(`Bearer ${SECRET}`)).json();
    expect(body.level).toBe("danger");
    expect(body.workspaces[0]).toMatchObject({ workspace: "Equipe", level: "danger", problems: ["breaker: detalhe"] });
  });
});
