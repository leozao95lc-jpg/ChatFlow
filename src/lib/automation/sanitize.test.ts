import { describe, expect, it } from "vitest";
import { GraphShapeError, sanitizeGraph, triggerOf } from "./sanitize";
import { templateGraph } from "./templates";

describe("forma do fluxo vinda do navegador", () => {
  it("aceita o modelo e arredonda posições", () => {
    const g = templateGraph("comment_link").graph;
    const raw = { ...g, nodes: g.nodes.map((n) => ({ ...n, x: n.x + 0.4 })) };
    const clean = sanitizeGraph(raw);
    expect(clean.nodes).toHaveLength(g.nodes.length);
    expect(clean.nodes.every((n) => Number.isInteger(n.x))).toBe(true);
  });
  it("recusa tipo desconhecido, chave inválida ou repetida, conexão para bloco inexistente", () => {
    const base = { nodes: [{ key: "t", type: "trigger", config: {} }], edges: [] as unknown[] };
    expect(() => sanitizeGraph({ ...base, nodes: [{ key: "t", type: "hack", config: {} }] })).toThrow(GraphShapeError);
    expect(() => sanitizeGraph({ ...base, nodes: [{ key: "a b; drop", type: "trigger", config: {} }] })).toThrow(/Identificador/);
    expect(() => sanitizeGraph({ ...base, nodes: [...base.nodes, ...base.nodes] })).toThrow(/repetido/);
    expect(() => sanitizeGraph({ ...base, edges: [{ source: "t", target: "x" }] })).toThrow(/inexistente/);
    expect(() => sanitizeGraph({ ...base, nodes: [{ key: "t", type: "trigger", config: [] }] })).toThrow(/Configuração/);
    expect(() => sanitizeGraph(null)).toThrow();
  });
  it("recusa fluxo grande demais", () => {
    const nodes = Array.from({ length: 61 }, (_, i) => ({ key: `n${i}`, type: "end", config: {} }));
    expect(() => sanitizeGraph({ nodes, edges: [] })).toThrow(/Máximo/);
    const huge = { nodes: [{ key: "t", type: "message", config: { text: "x".repeat(200_000) } }], edges: [] };
    expect(() => sanitizeGraph(huge)).toThrow(/grande demais/);
  });
  it("descarta conexões repetidas e normaliza a saída padrão", () => {
    const g = sanitizeGraph({
      nodes: [{ key: "a", type: "trigger", config: {} }, { key: "b", type: "end", config: {} }],
      edges: [{ source: "a", target: "b" }, { source: "a", target: "b", handle: "next" }],
    });
    expect(g.edges).toEqual([{ source: "a", target: "b", handle: "next" }]);
  });
  it("lê a configuração do gatilho com valores seguros", () => {
    expect(triggerOf({ nodes: [{ key: "t", type: "trigger", config: { event: "x", mediaIds: [1, "m"] } as never, x: 0, y: 0 }], edges: [] }))
      .toEqual({ event: "comment", accountId: null, mediaIds: ["m"] });
  });
});
