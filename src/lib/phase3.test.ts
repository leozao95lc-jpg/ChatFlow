import { describe, expect, it, vi } from "vitest";
import { formatRemaining, replyWindow } from "./messaging-window";
import { explainSendError, sendDirectText } from "./meta/send";
import { GraphError } from "./meta/graph";
import { parseWebhookPayload } from "./meta/webhook-events";
import { conversationsToEvents } from "./meta/polling";

describe("janela de 24 h", () => {
  const now = new Date("2026-11-19T12:00:00Z");
  it("aberta dentro de 24 h da última mensagem do contato", () => {
    const w = replyWindow("2026-11-19T10:00:00Z", now);
    expect(w.open).toBe(true);
    if (w.open) expect(formatRemaining(w.remainingMs)).toBe("22 h 00 min");
  });
  it("fechada depois de 24 h e quando o contato nunca escreveu", () => {
    expect(replyWindow("2026-11-18T11:59:59Z", now)).toMatchObject({ open: false, reason: "expired" });
    expect(replyWindow(null, now)).toMatchObject({ open: false, reason: "never" });
  });
});

describe("envio pela Meta", () => {
  it("envia texto para o IGSID com o token no cabeçalho", async () => {
    const fetchMock = vi.fn(async () => new Response(JSON.stringify({ recipient_id: "SEG-1", message_id: "mid-9" }), { status: 200 }));
    const r = await sendDirectText("IG-1", "TOKEN-X", "SEG-1", "Olá!", fetchMock as unknown as typeof fetch);
    const [url, init] = fetchMock.mock.calls[0] as unknown as [URL, RequestInit];
    expect(url.toString()).toBe("https://graph.facebook.com/v25.0/IG-1/messages");
    expect(init.method).toBe("POST");
    expect((init.headers as Record<string, string>).authorization).toBe("Bearer TOKEN-X");
    expect(JSON.parse(init.body as string)).toEqual({ recipient: { id: "SEG-1" }, message: { text: "Olá!" } });
    expect(r).toEqual({ recipientId: "SEG-1", messageId: "mid-9" });
  });
  it("explica os erros mais comuns em português", () => {
    expect(explainSendError(new GraphError("x", 400, 190))).toMatch(/token/i);
    expect(explainSendError(new GraphError("x", 400, 10, 2534022))).toMatch(/24 horas/);
    expect(new GraphError("x", 400, 10, 2534022).isAuthError).toBe(false); // janela não derruba a conta
    expect(explainSendError(new GraphError("x", 400, 10))).toMatch(/token|permissão/);
    expect(explainSendError(new GraphError("x", 400, 613))).toMatch(/Limite/);
    expect(explainSendError(new Error("The operation was aborted due to timeout"))).toMatch(/confira no Instagram/);
    expect(explainSendError(new TypeError("fetch failed"))).toMatch(/Sem conexão/);
  });
});

describe("destinatário nos eventos (para identificar o contato em respostas da conta)", () => {
  it("webhook: eco traz o destinatário", () => {
    const [e] = parseWebhookPayload({
      object: "instagram",
      entry: [{ id: "IG-1", messaging: [{ sender: { id: "IG-1" }, recipient: { id: "SEG-1" }, timestamp: 1, message: { mid: "m", text: "oi", is_echo: true } }] }],
    });
    expect(e).toMatchObject({ isEcho: true, recipientId: "SEG-1" });
  });
  it("consulta: campo 'to' vira destinatário", () => {
    const [e] = conversationsToEvents(
      { data: [{ id: "c", updated_time: "2026-11-19T10:00:00+0000", messages: { data: [
        { id: "m", message: "resposta", created_time: "2026-11-19T10:00:00+0000", from: { id: "IG-1" }, to: { data: [{ id: "SEG-1", username: "seg" }] } },
      ] } }] },
      "IG-1",
      new Date("2026-11-19T00:00:00Z"),
    );
    expect(e).toMatchObject({ isEcho: true, recipientId: "SEG-1", recipientUsername: "seg" });
  });
});
