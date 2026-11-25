import { beforeEach, describe, expect, it, vi } from "vitest";

const ctx = { role: "owner", workspace: { id: "WS-1" }, user: { id: "U-1" }, supabase: {} };
const created: Record<string, unknown>[] = [];
let existingProfile: unknown = null;

vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));
vi.mock("@/lib/workspace", () => ({ getContext: async () => ctx }));
vi.mock("@/lib/supabase/admin", () => ({
  createAdminClient: () => ({
    from: () => ({ select: () => ({ eq: () => ({ maybeSingle: async () => ({ data: existingProfile }) }) }) }),
    auth: { admin: { createUser: async (args: Record<string, unknown>) => (created.push(args), { error: null }) } },
  }),
}));

const { addTeamMember } = await import("./actions");
const form = (o: Record<string, string>) => {
  const f = new FormData();
  for (const [k, v] of Object.entries(o)) f.set(k, v);
  return f;
};
const empty = { ok: false, message: null };

describe("adicionar pessoa à equipe", () => {
  beforeEach(() => {
    created.length = 0;
    existingProfile = null;
    ctx.role = "owner";
  });

  it("cria o login com senha provisória e convite para ESTE espaço de trabalho", async () => {
    const r = await addTeamMember(empty, form({ email: " Ana@Teste.dev ", role: "admin", full_name: "Ana" }));
    expect(r.ok).toBe(true);
    expect(r.password).toMatch(/^[A-Za-z2-9]{14}$/);
    expect(created[0]).toMatchObject({
      email: "ana@teste.dev",
      email_confirm: true,
      app_metadata: { chatflow_workspace: "WS-1", chatflow_role: "admin" },
    });
  });

  it("só o proprietário adiciona; papel de proprietário não é aceito; e-mail repetido é recusado", async () => {
    ctx.role = "admin";
    expect((await addTeamMember(empty, form({ email: "a@b.co", role: "agent" }))).ok).toBe(false);
    ctx.role = "owner";
    expect((await addTeamMember(empty, form({ email: "a@b.co", role: "owner" }))).message).toMatch(/Papel inválido/);
    existingProfile = { id: "X" };
    expect((await addTeamMember(empty, form({ email: "a@b.co", role: "agent" }))).message).toMatch(/já tem cadastro/);
    expect(created).toHaveLength(0);
  });
});
