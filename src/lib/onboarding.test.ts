import { describe, expect, it } from "vitest";
import { buildOnboardingSteps } from "./onboarding";

const zero = { accounts: 0, automations: 0, published: 0, members: 0 };

describe("passos de início", () => {
  it("começa tudo pendente", () => {
    const steps = buildOnboardingSteps(zero);
    expect(steps.every((s) => !s.done)).toBe(true);
    expect(steps.map((s) => s.id)).toEqual(["conta", "automacao", "publicar", "equipe"]);
  });

  it("marca cada passo pelo dado real", () => {
    const steps = buildOnboardingSteps({ accounts: 1, automations: 2, published: 0, members: 1 });
    expect(Object.fromEntries(steps.map((s) => [s.id, s.done]))).toEqual({
      conta: true,
      automacao: true,
      publicar: false,
      equipe: false,
    });
  });

  it("a equipe só conta como feita com mais de uma pessoa (o proprietário já é uma)", () => {
    expect(buildOnboardingSteps({ ...zero, members: 1 }).find((s) => s.id === "equipe")?.done).toBe(false);
    expect(buildOnboardingSteps({ ...zero, members: 2 }).find((s) => s.id === "equipe")?.done).toBe(true);
  });
});
