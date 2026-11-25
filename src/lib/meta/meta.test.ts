import { beforeEach, describe, expect, it, vi } from "vitest";
import { signMetaPayload, verifyMetaSignature } from "./signature";
import { parseWebhookPayload, toIso } from "./webhook-events";

vi.mock("@/lib/supabase/admin", () => ({ createAdminClient: () => ({}) }));
vi.mock("@/lib/events/store", () => ({ storeEvents: vi.fn(), processPendingEvents: vi.fn(async () => ({ processed: 0, ignored: 0, failed: 0 })) }));
// "after" só existe dentro de uma requisição do Next; no teste, roda na hora.
const afterTasks: Promise<unknown>[] = [];
vi.mock("next/server", () => ({ after: (fn: () => Promise<unknown>) => void afterTasks.push(fn()) }));
vi.mock("@/lib/engine/run", () => ({ runEngine: vi.fn(async () => ({ events: 0, started: 0, resumed: 0, completed: 0, waiting: 0, failed: 0, skipped: 0 })) }));
const { storeEvents } = await import("@/lib/events/store");
const { GET, POST } = await import("@/app/api/webhooks/meta/route");
const storeMock = vi.mocked(storeEvents);

const SECRET = "segredo-de-teste";

const commentPayload = {
  object: "instagram",
  entry: [
    {
      id: "1784000000000001",
      time: 1794500000,
      changes: [
        {
          field: "comments",
          value: { from: { id: "999", username: "seguidor.teste" }, media: { id: "555" }, id: "c-123", text: "QUERO" },
        },
      ],
    },
  ],
};

const messagePayload = {
  object: "instagram",
  entry: [
    {
      id: "1784000000000001",
      time: 1794500000000,
      messaging: [
        { sender: { id: "999" }, recipient: { id: "1784000000000001" }, timestamp: 1794500000000, message: { mid: "m-1", text: "Oi" } },
        { sender: { id: "1784000000000001" }, recipient: { id: "999" }, timestamp: 1794500001000, message: { mid: "m-2", text: "Olá!", is_echo: true } },
      ],
    },
  ],
};

describe("assinatura do webhook", () => {
  const body = JSON.stringify(commentPayload);
  it("aceita assinatura correta", () => {
    expect(verifyMetaSignature(body, signMetaPayload(body, SECRET), SECRET)).toBe(true);
  });
  it("recusa segredo errado, corpo alterado, cabeçalho ausente ou malformado", () => {
    expect(verifyMetaSignature(body, signMetaPayload(body, "outro"), SECRET)).toBe(false);
    expect(verifyMetaSignature(body + " ", signMetaPayload(body, SECRET), SECRET)).toBe(false);
    expect(verifyMetaSignature(body, null, SECRET)).toBe(false);
    expect(verifyMetaSignature(body, "sha1=abc", SECRET)).toBe(false);
    expect(verifyMetaSignature(body, "sha256=zz", SECRET)).toBe(false);
    expect(verifyMetaSignature(body, signMetaPayload(body, ""), "")).toBe(false);
  });
});

describe("interpretação dos eventos", () => {
  it("lê comentário com remetente e texto", () => {
    const [e] = parseWebhookPayload(commentPayload);
    expect(e).toMatchObject({ kind: "comentario", senderId: "999", senderUsername: "seguidor.teste", text: "QUERO", isEcho: false, key: "comments:c-123" });
    expect(e.occurredAt).toBe(new Date(1794500000 * 1000).toISOString());
  });
  it("lê mensagens, marca eco e usa a mesma chave da consulta periódica", () => {
    const [a, b] = parseWebhookPayload(messagePayload);
    expect(a).toMatchObject({ kind: "mensagem", senderId: "999", text: "Oi", isEcho: false, key: "messages:m-1" });
    expect(b).toMatchObject({ kind: "mensagem", isEcho: true, key: "messages:m-2" });
  });
  it("ignora payload que não é do Instagram", () => {
    expect(parseWebhookPayload({ object: "page", entry: [] })).toEqual([]);
    expect(parseWebhookPayload(null)).toEqual([]);
    expect(parseWebhookPayload("x")).toEqual([]);
  });
  it("converte datas da Graph API (com fuso +0000)", () => {
    expect(toIso("2026-11-19T14:21:53+0000")).toBe("2026-11-19T14:21:53.000Z");
  });
});

describe("rota /api/webhooks/meta", () => {
  const url = "http://localhost/api/webhooks/meta";
  beforeEach(() => {
    process.env.META_WEBHOOK_VERIFY_TOKEN = "token-ok";
    process.env.INSTAGRAM_APP_SECRET = SECRET;
    storeMock.mockReset();
    storeMock.mockResolvedValue({ stored: 2, duplicates: 0 });
  });

  it("GET devolve o challenge só com o token certo", async () => {
    const ok = await GET(new Request(`${url}?hub.mode=subscribe&hub.verify_token=token-ok&hub.challenge=12345`));
    expect(ok.status).toBe(200);
    expect(await ok.text()).toBe("12345");
    const bad = await GET(new Request(`${url}?hub.mode=subscribe&hub.verify_token=errado&hub.challenge=12345`));
    expect(bad.status).toBe(403);
  });

  it("POST grava evento assinado como origem webhook", async () => {
    const body = JSON.stringify(messagePayload);
    const res = await POST(new Request(url, { method: "POST", body, headers: { "x-hub-signature-256": signMetaPayload(body, SECRET) } }));
    expect(res.status).toBe(200);
    expect(storeMock).toHaveBeenCalledOnce();
    const [, events, source] = storeMock.mock.calls[0];
    expect(source).toBe("webhook");
    expect(events.map((e) => e.key)).toEqual(["messages:m-1", "messages:m-2"]);
    // Processamento e motor rodam depois da resposta
    await Promise.all(afterTasks);
    const { runEngine } = await import("@/lib/engine/run");
    expect(runEngine).toHaveBeenCalled();
  });

  it("POST sem assinatura é recusado e nada é gravado", async () => {
    const res = await POST(new Request(url, { method: "POST", body: JSON.stringify(messagePayload) }));
    expect(res.status).toBe(401);
    expect(storeMock).not.toHaveBeenCalled();
  });

  it("falha ao gravar devolve 500 para a Meta reenviar", async () => {
    storeMock.mockRejectedValueOnce(new Error("banco fora"));
    const body = JSON.stringify(commentPayload);
    const res = await POST(new Request(url, { method: "POST", body, headers: { "x-hub-signature-256": signMetaPayload(body, SECRET) } }));
    expect(res.status).toBe(500);
  });

  it("falha fechado quando o segredo não está configurado", async () => {
    delete process.env.INSTAGRAM_APP_SECRET;
    const r = await POST(new Request(url, { method: "POST", body: "{}" }));
    expect(r.status).toBe(503);
  });
});
