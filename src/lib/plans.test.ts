import { describe, expect, it } from "vitest";
import { checkLimit, limitMessage, planOf, PLANS } from "./plans";

const gratis = PLANS.gratis;

describe("planos e limites", () => {
  it("espaço sem plano conhecido cai no gratuito", () => {
    expect(planOf(null).id).toBe("gratis");
    expect(planOf("enterprise-x").id).toBe("gratis");
    expect(planOf("gratis").id).toBe("gratis");
  });

  it("permite até o limite e bloqueia a partir dele", () => {
    expect(checkLimit(gratis, "automacoes", 19).allowed).toBe(true);
    const bloqueado = checkLimit(gratis, "automacoes", 20);
    expect(bloqueado.allowed).toBe(false);
    expect(bloqueado.limit).toBe(20);
    expect(bloqueado.message).toMatch(/até 20 automações/);
  });

  it("mensagem no singular quando o limite é 1", () => {
    const plano = { ...gratis, limits: { contas: 1, automacoes: 1, membros: 1 } };
    expect(limitMessage(plano, "contas")).toMatch(/até 1 conta do Instagram/);
    expect(limitMessage(plano, "membros")).toMatch(/até 1 pessoa na equipe/);
  });

  it("cada item tem o seu limite próprio", () => {
    expect(checkLimit(gratis, "contas", 2).allowed).toBe(false);
    expect(checkLimit(gratis, "membros", 4).allowed).toBe(true);
  });
});
