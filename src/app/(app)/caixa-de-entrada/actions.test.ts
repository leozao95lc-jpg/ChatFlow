import { beforeEach, describe, expect, it, vi } from "vitest";
import { GraphError } from "@/lib/meta/graph";

// Estado simulado do banco visto pela sessão do usuário (RLS)
let conversation: Record<string, unknown> | null;
const inserted: Record<string, unknown>[] = [];
const updated: Record<string, unknown>[] = [];

vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));
vi.mock("@/lib/workspace", () => ({
  getContext: async () => ({
    user: { id: "USER-1" },
    workspace: { id: "WS-1" },
    supabase: {
      from: (table: string) => ({
        select: () => ({ eq: () => ({ maybeSingle: async () => ({ data: table === "conversations" ? conversation : null, error: null }) }) }),
        insert: async (row: Record<string, unknown>) => {
          inserted.push({ table, ...row });
          return { error: null };
        },
        update: (values: Record<string, unknown>) => ({
          eq: (_c: string, id: string) => {
            updated.push({ table, id, ...values });
            return Object.assign(Promise.resolve({ error: null }), { select: async () => ({ data: [{ id }], error: null }) });
          },
        }),
      }),
    },
  }),
}));
vi.mock("@/lib/supabase/admin", () => ({
  createAdminClient: () => ({
    from: () => ({ select: () => ({ eq: () => ({ maybeSingle: async () => ({ data: { token_encrypted: "v1:x" } }) }) }) }),
  }),
}));
vi.mock("@/lib/crypto/token", () => ({ decryptToken: () => "TOKEN" }));
const sendMock = vi.fn();
vi.mock("@/lib/meta/send", async (orig) => ({
  ...(await orig<typeof import("@/lib/meta/send")>()),
  sendDirectText: (...args: unknown[]) => sendMock(...args),
}));

const { sendReply, takeOver } = await import("./actions");
const CONV = "11111111-1111-4111-8111-111111111111";
const form = (text: string) => {
  const f = new FormData();
  f.set("text", text);
  return f;
};
const initial = { ok: false, message: null };

describe("resposta manual (sendReply)", () => {
  beforeEach(() => {
    inserted.length = 0;
    updated.length = 0;
    sendMock.mockReset();
    conversation = {
      id: CONV,
      workspace_id: "WS-1",
      last_inbound_at: new Date(Date.now() - 3600_000).toISOString(),
      contacts: { ig_scoped_id: "SEG-1" },
      connected_accounts: { id: "ACC-1", ig_user_id: "IG-1", status: "active" },
    };
  });

  it("envia, grava como mensagem da equipe e passa a conversa para a equipe", async () => {
    sendMock.mockResolvedValue({ recipientId: "SEG-1", messageId: "mid-1" });
    const r = await sendReply(CONV, initial, form("  Olá!  "));
    expect(r).toEqual({ ok: true, message: null });
    expect(sendMock).toHaveBeenCalledWith("IG-1", "TOKEN", "SEG-1", "Olá!");
    expect(inserted[0]).toMatchObject({ table: "messages", ig_message_id: "mid-1", direction: "outbound", sender_type: "human", sent_by: "USER-1", text: "Olá!" });
    expect(updated[0]).toMatchObject({ table: "conversations", handler: "human", automation_paused: true, assigned_to: "USER-1", unread_count: 0 });
  });

  it("bloqueia fora da janela de 24 h sem chamar a Meta", async () => {
    conversation!.last_inbound_at = new Date(Date.now() - 25 * 3600_000).toISOString();
    const r = await sendReply(CONV, initial, form("oi"));
    expect(r.ok).toBe(false);
    expect(r.message).toMatch(/24 horas/);
    expect(sendMock).not.toHaveBeenCalled();
  });

  it("bloqueia quando o contato nunca escreveu no Direct", async () => {
    conversation!.last_inbound_at = null;
    expect((await sendReply(CONV, initial, form("oi"))).ok).toBe(false);
    expect(sendMock).not.toHaveBeenCalled();
  });

  it("bloqueia conta que precisa ser reconectada", async () => {
    (conversation!.connected_accounts as Record<string, unknown>).status = "error";
    expect((await sendReply(CONV, initial, form("oi"))).message).toMatch(/reconectada/);
    expect(sendMock).not.toHaveBeenCalled();
  });

  it("valida texto vazio, longo demais e id inválido", async () => {
    expect((await sendReply(CONV, initial, form("   "))).message).toMatch(/Escreva/);
    expect((await sendReply(CONV, initial, form("x".repeat(1001)))).message).toMatch(/1000/);
    expect((await sendReply("nao-e-uuid", initial, form("oi"))).message).toMatch(/inválida/);
    expect(sendMock).not.toHaveBeenCalled();
  });

  it("conversa de outro workspace (RLS devolve vazio) não envia", async () => {
    conversation = null;
    expect((await sendReply(CONV, initial, form("oi"))).message).toMatch(/não encontrada/);
    expect(sendMock).not.toHaveBeenCalled();
  });

  it("erro da Meta vira mensagem clara e nada é gravado", async () => {
    sendMock.mockRejectedValue(new GraphError("Outside of allowed window", 400, 10, 2534022));
    const r = await sendReply(CONV, initial, form("oi"));
    expect(r).toMatchObject({ ok: false });
    expect(r.message).toMatch(/janela de 24 horas/);
    expect(inserted).toHaveLength(0);
  });
});

describe("assumir atendimento", () => {
  it("pausa a automação e atribui ao usuário", async () => {
    updated.length = 0;
    expect(await takeOver(CONV)).toEqual({ ok: true, message: null });
    expect(updated[0]).toMatchObject({ handler: "human", automation_paused: true, assigned_to: "USER-1" });
  });
});
