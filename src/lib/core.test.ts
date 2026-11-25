import { describe, expect, it, vi } from "vitest";
import { randomBytes } from "node:crypto";
import { decryptToken, encryptToken, parseKey } from "./crypto/token";
import { conversationsToEvents, fetchRecentDirectEvents, pollDirect, pollSince, POLL_OVERLAP_MS } from "./meta/polling";
import { GraphError } from "./meta/graph";
import { storeEvents } from "./events/store";
import { safeNext } from "./safe-next";
import { pct } from "./metrics";
import type { WebhookEvent } from "./meta/webhook-events";

describe("criptografia de tokens", () => {
  const key = randomBytes(32);

  it("criptografa e recupera o token", () => {
    const enc = encryptToken("EAAd-token-secreto", key);
    expect(enc.startsWith("v1:")).toBe(true);
    expect(enc).not.toContain("token-secreto");
    expect(decryptToken(enc, key)).toBe("EAAd-token-secreto");
  });
  it("usa IV aleatório: mesmo token gera cifras diferentes", () => {
    expect(encryptToken("abc", key)).not.toBe(encryptToken("abc", key));
  });
  it("recusa cifra adulterada ou chave errada", () => {
    const enc = encryptToken("abc", key);
    const parts = enc.split(":");
    parts[3] = Buffer.from("xyz").toString("base64url");
    expect(() => decryptToken(parts.join(":"), key)).toThrow();
    expect(() => decryptToken(enc, randomBytes(32))).toThrow();
    expect(() => decryptToken("v2:a:b:c", key)).toThrow(/Formato/);
  });
  it("valida a chave", () => {
    expect(() => parseKey(undefined)).toThrow(/não configurada/);
    expect(() => parseKey(randomBytes(16).toString("base64"))).toThrow(/32 bytes/);
    expect(parseKey(randomBytes(32).toString("base64"))).toHaveLength(32);
  });
});

describe("consulta periódica do Direct", () => {
  const now = new Date("2026-11-19T15:00:00Z");
  const resp = {
    data: [
      {
        id: "conv-1",
        updated_time: "2026-11-19T14:58:00+0000",
        messages: {
          data: [
            { id: "mid-new", message: "teste a3", created_time: "2026-11-19T14:58:00+0000", from: { id: "seg-1", username: "seguidor" } },
            { id: "mid-echo", message: "Resposta", created_time: "2026-11-19T14:57:00+0000", from: { id: "IG-1", username: "conta" } },
            { id: "mid-old", message: "antiga", created_time: "2026-11-18T10:00:00+0000", from: { id: "seg-1" } },
          ],
        },
      },
      { id: "conv-velha", updated_time: "2026-11-01T10:00:00+0000", messages: { data: [{ id: "x", created_time: "2026-11-01T10:00:00+0000" }] } },
    ],
  };

  it("primeira consulta olha 24 h; as seguintes, desde a última com margem", () => {
    expect(pollSince(null, now).toISOString()).toBe("2026-11-18T15:00:00.000Z");
    expect(now.getTime() - pollSince(now.toISOString(), now).getTime()).toBe(POLL_OVERLAP_MS);
  });

  it("gera eventos só do período, com a mesma chave do webhook e eco marcado", () => {
    const events = conversationsToEvents(resp, "IG-1", new Date("2026-11-19T14:00:00Z"));
    expect(events.map((e) => e.key)).toEqual(["messages:mid-new", "messages:mid-echo"]);
    expect(events[0]).toMatchObject({ senderUsername: "seguidor", text: "teste a3", isEcho: false, accountId: "IG-1" });
    expect(events[1].isEcho).toBe(true);
  });

  /** Simula a Graph API: lista leve de conversas e detalhe de cada uma. */
  function graphMock() {
    const calls: URL[] = [];
    const fetchMock = vi.fn(async (url: URL, init: RequestInit) => {
      calls.push(url);
      expect((init.headers as Record<string, string>).authorization).toBe("Bearer TOKEN-X");
      if (url.pathname.endsWith("/conversations")) {
        return new Response(JSON.stringify({ data: resp.data.map(({ id, updated_time }) => ({ id, updated_time })) }), { status: 200 });
      }
      const id = url.pathname.split("/").pop();
      const conv = resp.data.find((c) => c.id === id)!;
      return new Response(JSON.stringify({ updated_time: conv.updated_time, messages: conv.messages }), { status: 200 });
    });
    return { calls, fetchMock: fetchMock as unknown as typeof fetch };
  }

  it("pede a lista leve e só depois as mensagens das conversas que mudaram", async () => {
    const { calls, fetchMock } = graphMock();
    const events = await fetchRecentDirectEvents("IG-1", "TOKEN-X", new Date("2026-11-19T14:00:00Z"), fetchMock);
    expect(calls.map((u) => u.pathname.replace(/^\/v[\d.]+/, ""))).toEqual(["/IG-1/conversations", "/conv-1"]);
    expect(calls[0].searchParams.get("fields")).toBe("id,updated_time");
    expect(calls.every((u) => u.host === "graph.facebook.com" && !u.toString().includes("TOKEN-X"))).toBe(true);
    expect(events.map((e) => e.key)).toEqual(["messages:mid-new", "messages:mid-echo"]);
  });

  it("sem conversa nova, faz um único pedido", async () => {
    const { calls, fetchMock } = graphMock();
    const events = await fetchRecentDirectEvents("IG-1", "TOKEN-X", new Date("2026-11-19T14:59:00Z"), fetchMock);
    expect(calls).toHaveLength(1);
    expect(events).toEqual([]);
  });

  it("com o cursor, não busca de novo a conversa que não mudou (economiza cota da Meta)", async () => {
    const since = new Date("2026-11-19T14:00:00Z");
    const first = graphMock();
    const r1 = await pollDirect("IG-1", "TOKEN-X", since, {}, first.fetchMock);
    expect(first.calls).toHaveLength(2);
    const second = graphMock();
    const r2 = await pollDirect("IG-1", "TOKEN-X", since, r1.cursor, second.fetchMock);
    expect(second.calls).toHaveLength(1);
    expect(r2.events).toEqual([]);
  });

  it("limite da Meta vira GraphError de limite, com espera de pelo menos 15 min", async () => {
    const fetchMock = vi.fn(async () =>
      new Response(JSON.stringify({ error: { message: "Application request limit reached", code: 4 } }), {
        status: 400,
        headers: { "x-app-usage": JSON.stringify({ call_count: 104, total_cputime: 3, total_time: 5 }) },
      }));
    const err = await fetchRecentDirectEvents("IG-1", "T", now, fetchMock as unknown as typeof fetch).catch((e) => e);
    expect(err.isRateLimit).toBe(true);
    expect(err.isAuthError).toBe(false);
    expect(err.usage.pct).toBe(104);
    expect(err.retryAfterMinutes).toBe(15);
  });

  it("erro de token vira GraphError de autenticação", async () => {
    const fetchMock = vi.fn(async () => new Response(JSON.stringify({ error: { message: "expirado", code: 190 } }), { status: 400 }));
    const err = await fetchRecentDirectEvents("IG-1", "T", now, fetchMock as unknown as typeof fetch).catch((e) => e);
    expect(err).toBeInstanceOf(GraphError);
    expect(err.isAuthError).toBe(true);
  });
});

describe("gravação de eventos", () => {
  const ev = (key: string, accountId: string): WebhookEvent => ({
    key, accountId, kind: "mensagem", field: "messages", senderId: "s", senderUsername: null,
    text: "oi", recipientId: null, recipientUsername: null, isEcho: false, occurredAt: "2026-11-19T14:00:00.000Z", raw: {},
  });

  function fakeDb(insertedCount: number) {
    const upserted: unknown[] = [];
    const db = {
      from: (table: string) => {
        if (table === "connected_accounts") {
          return { select: () => ({ in: async () => ({ data: [{ ig_user_id: "IG-1", workspace_id: "WS-1" }], error: null }) }) };
        }
        return {
          upsert: (rows: unknown[], opts: unknown) => {
            upserted.push({ rows, opts });
            return { select: async () => ({ data: Array.from({ length: insertedCount }, (_, i) => ({ id: i })), error: null }) };
          },
        };
      },
    };
    return { db, upserted };
  }

  it("associa ao workspace, ignora conta desconhecida e remove repetidos do lote", async () => {
    const { db, upserted } = fakeDb(2);
    const result = await storeEvents(db as never, [ev("k1", "IG-1"), ev("k1", "IG-1"), ev("k2", "IG-X")], "polling");
    const { rows, opts } = upserted[0] as { rows: Record<string, unknown>[]; opts: Record<string, unknown> };
    expect(opts).toEqual({ onConflict: "event_key", ignoreDuplicates: true });
    expect(rows).toHaveLength(2);
    expect(rows[0]).toMatchObject({ event_key: "k1", workspace_id: "WS-1", status: "received", source: "polling" });
    expect(rows[1]).toMatchObject({ event_key: "k2", workspace_id: null, status: "ignored" });
    expect(result).toEqual({ stored: 2, duplicates: 1 });
  });

  it("lote vazio não toca no banco", async () => {
    expect(await storeEvents({} as never, [], "webhook")).toEqual({ stored: 0, duplicates: 0 });
  });
});

describe("redirecionamento após login", () => {
  it("aceita caminhos internos e bloqueia externos", () => {
    expect(safeNext("/contatos")).toBe("/contatos");
    for (const bad of ["https://mal.com", "//mal.com", "/\\mal.com", "", null, "/a\r\nSet-Cookie: x"]) {
      expect(safeNext(bad)).toBe("/dashboard");
    }
  });
});

describe("indicadores", () => {
  it("percentual sem divisão por zero", () => {
    expect(pct(1, 4)).toBe("25,0%");
    expect(pct(0, 0)).toBe("—");
  });
});
