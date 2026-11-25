import { beforeEach, describe, expect, it } from "vitest";
import { connectInstagram } from "./connect";
import { decryptToken } from "@/lib/crypto/token";

process.env.TOKEN_ENCRYPTION_KEY = Buffer.alloc(32, 7).toString("base64");
const TOKEN = "EAAB" + "x".repeat(120);

type Row = Record<string, unknown>;
let accountsTable: Row[];
let credentials: Row[];
let calls: string[];

function db() {
  return {
    from(table: string) {
      const rows = table === "connected_accounts" ? accountsTable : credentials;
      let filter: [string, unknown] | null = null;
      const api = {
        select: () => api,
        eq: (k: string, v: unknown) => ((filter = [k, v]), api),
        maybeSingle: async () => ({ data: rows.find((r) => filter && r[filter[0]] === filter[1]) ?? null, error: null }),
        upsert: (row: Row) => {
          const key = table === "connected_accounts" ? "ig_user_id" : "account_id";
          const i = rows.findIndex((r) => r[key] === row[key]);
          const saved = i >= 0 ? Object.assign(rows[i], row) : (rows.push({ id: `acc-${rows.length + 1}`, ...row }), rows[rows.length - 1]);
          const res = { data: saved, error: null };
          return { select: () => ({ single: async () => res }), then: (f: (v: typeof res) => unknown) => Promise.resolve(res).then(f) };
        },
      };
      return api;
    },
  } as never;
}

const meta = (accounts: { id: string; username: string }[], opts: { fail?: number; subscribeFails?: boolean } = {}) =>
  (async (url: URL, init?: RequestInit) => {
    calls.push(`${init?.method ?? "GET"} ${url.pathname}`);
    if (opts.fail) return new Response(JSON.stringify({ error: { message: "bad", code: opts.fail } }), { status: 400 });
    if (url.pathname.endsWith("/subscribed_apps")) {
      return opts.subscribeFails
        ? new Response(JSON.stringify({ error: { message: "no", code: 200 } }), { status: 400 })
        : new Response(JSON.stringify({ success: true }));
    }
    return new Response(JSON.stringify({ data: accounts }));
  }) as unknown as typeof fetch;

describe("conectar Instagram pela tela", () => {
  beforeEach(() => {
    accountsTable = [];
    credentials = [];
    calls = [];
  });

  it("conecta, guarda o token criptografado e inscreve nos webhooks", async () => {
    const r = await connectInstagram(db(), "WS", ` ${TOKEN}\n`, undefined, meta([{ id: "1784", username: "demalaycuias" }]));
    expect(r).toEqual({ kind: "connected", username: "demalaycuias", webhookSubscribed: true, reconnected: false });
    expect(accountsTable[0]).toMatchObject({ workspace_id: "WS", ig_user_id: "1784", status: "active" });
    expect(credentials[0].token_encrypted).not.toContain(TOKEN);
    expect(decryptToken(credentials[0].token_encrypted as string)).toBe(TOKEN);
    expect(calls).toContain("POST /v25.0/1784/subscribed_apps");
  });

  it("token com várias contas: pede para escolher e conecta a escolhida", async () => {
    const accs = [{ id: "1", username: "a" }, { id: "2", username: "b" }];
    expect((await connectInstagram(db(), "WS", TOKEN, undefined, meta(accs))).kind).toBe("choose");
    expect(accountsTable).toHaveLength(0);
    const r = await connectInstagram(db(), "WS", TOKEN, "2", meta(accs));
    expect(r).toMatchObject({ kind: "connected", username: "b" });
    expect((await connectInstagram(db(), "WS", TOKEN, "9", meta(accs))).kind).toBe("error");
  });

  it("reconectar atualiza o token e tira a conta do estado de erro", async () => {
    accountsTable.push({ id: "acc-1", workspace_id: "WS", ig_user_id: "1784", status: "error", last_error: "Token expirado" });
    const r = await connectInstagram(db(), "WS", TOKEN, undefined, meta([{ id: "1784", username: "x" }]));
    expect(r).toMatchObject({ kind: "connected", reconnected: true });
    expect(accountsTable[0]).toMatchObject({ status: "active", last_error: null });
  });

  it("recusa: token inválido, conta de outro espaço, texto que não é token", async () => {
    expect(await connectInstagram(db(), "WS", TOKEN, undefined, meta([], { fail: 190 }))).toMatchObject({ kind: "error", message: expect.stringMatching(/recusou o token/) });
    accountsTable.push({ id: "acc-1", workspace_id: "OUTRO", ig_user_id: "1784" });
    expect(await connectInstagram(db(), "WS", TOKEN, undefined, meta([{ id: "1784", username: "x" }]))).toMatchObject({ kind: "error", message: expect.stringMatching(/outro espaço/) });
    expect((await connectInstagram(db(), "WS", "minha senha", undefined, meta([]))).kind).toBe("error");
    expect(calls.filter((c) => c.startsWith("GET"))).toHaveLength(2); // texto inválido nem chama a Meta
  });

  it("falha na inscrição dos webhooks não perde a conexão, mas avisa", async () => {
    const r = await connectInstagram(db(), "WS", TOKEN, undefined, meta([{ id: "1784", username: "x" }], { subscribeFails: true }));
    expect(r).toMatchObject({ kind: "connected", webhookSubscribed: false });
    expect(credentials).toHaveLength(1);
  });
});
