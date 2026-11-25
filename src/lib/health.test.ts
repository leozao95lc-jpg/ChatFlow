import { describe, expect, it } from "vitest";
import { evaluateHealth, overallLevel, type HealthInput } from "./health";

const now = new Date("2026-11-19T21:00:00Z");
const ago = (min: number) => new Date(now.getTime() - min * 60_000).toISOString();
const base: HealthInput = {
  autoPoll: true,
  accounts: [{ username: "conta", status: "active", lastPolledAt: ago(1), lastError: null }],
  stuckEvents: 0,
  overdueExecutions: 0,
  failedEvents24h: 0,
  failedExecutions24h: 0,
  autoPaused: 0,
};
const level = (h: Partial<HealthInput>, id: string) => evaluateHealth({ ...base, ...h }, now).find((c) => c.id === id)?.level;

describe("saúde do sistema", () => {
  it("tudo em dia fica verde", () => {
    expect(overallLevel(evaluateHealth(base, now))).toBe("ok");
  });
  it("consulta parada há mais de 5 min é problema", () => {
    expect(level({ accounts: [{ ...base.accounts[0], lastPolledAt: ago(6) }] }, "poll-conta")).toBe("danger");
    expect(level({ accounts: [{ ...base.accounts[0], lastPolledAt: ago(4) }] }, "poll-conta")).toBe("ok");
  });
  it("token recusado e conta sem consulta são problemas; desconectada é atenção", () => {
    expect(level({ accounts: [{ ...base.accounts[0], status: "error" }] }, "poll-conta")).toBe("danger");
    expect(level({ accounts: [{ ...base.accounts[0], lastPolledAt: null }] }, "poll-conta")).toBe("danger");
    expect(level({ accounts: [{ ...base.accounts[0], status: "revoked" }] }, "poll-conta")).toBe("warning");
  });
  it("pausa da Meta é atenção (retoma sozinha), mesmo com a consulta parada", () => {
    const acc = { ...base.accounts[0], lastPolledAt: ago(30), rateLimitedUntil: new Date(now.getTime() + 600_000).toISOString() };
    expect(level({ accounts: [acc] }, "poll-conta")).toBe("warning");
    expect(level({ accounts: [{ ...base.accounts[0], usagePct: 80 }] }, "poll-conta")).toBe("warning");
  });
  it("consulta parada mostra o último erro", () => {
    const c = evaluateHealth({ ...base, accounts: [{ ...base.accounts[0], lastPolledAt: ago(30), lastError: "boom" }] }, now);
    expect(c.find((x) => x.id === "poll-conta")?.detail).toContain("boom");
  });
  it("consulta manual: sem busca recente não é problema; pausa da Meta continua aparecendo", () => {
    expect(level({ autoPoll: false, accounts: [{ ...base.accounts[0], lastPolledAt: ago(600) }] }, "poll-conta")).toBe("ok");
    const paused = { ...base.accounts[0], rateLimitedUntil: new Date(now.getTime() + 600_000).toISOString() };
    expect(level({ autoPoll: false, accounts: [paused] }, "poll-conta")).toBe("warning");
    expect(level({ autoPoll: false, accounts: [{ ...base.accounts[0], status: "error" }] }, "poll-conta")).toBe("danger");
  });
  it("sem conta conectada é problema", () => {
    expect(level({ accounts: [] }, "account")).toBe("danger");
  });
  it("fila parada, espera atrasada e pausa automática são problemas; falhas isoladas são atenção", () => {
    expect(level({ stuckEvents: 1 }, "events")).toBe("danger");
    expect(level({ overdueExecutions: 2 }, "resume")).toBe("danger");
    expect(level({ autoPaused: 1 }, "breaker")).toBe("danger");
    expect(level({ failedExecutions24h: 1 }, "failures")).toBe("warning");
    expect(overallLevel(evaluateHealth({ ...base, failedEvents24h: 3 }, now))).toBe("warning");
  });
});
