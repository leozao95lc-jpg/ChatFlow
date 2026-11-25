import { describe, expect, it, vi } from "vitest";
import { renderText, unknownVariables } from "./variables";
import { matchRoute } from "./keyword";
import { validateGraph } from "./validate";
import { simulate } from "./simulate";
import { handlesFor, type FlowGraph, type FlowNode } from "./types";

const n = (key: string, type: FlowNode["type"], config: unknown): FlowNode => ({
  key,
  type,
  config: config as FlowNode["config"],
  x: 0,
  y: 0,
});
const e = (source: string, target: string, handle = "next") => ({
  source,
  target,
  handle,
});
const trig = n("t", "trigger", {
  event: "comment",
  accountId: null,
  mediaIds: [],
});

describe("variáveis", () => {
  it("{usuario} vira o @ do contato", () => {
    expect(renderText("Oi {usuario}! Tudo bem?", { username: "maria" })).toBe(
      "Oi @maria! Tudo bem?",
    );
    expect(renderText("{USUARIO} te mandei", { username: "@joao" })).toBe(
      "@joao te mandei",
    );
  });
  it("sem nome do contato, some sem deixar sobras", () => {
    expect(renderText("Oi {usuario}! Aqui está", { username: null })).toBe(
      "Oi! Aqui está",
    );
    expect(renderText("Enviado, {usuario}! Confere", { username: null })).toBe(
      "Enviado! Confere",
    );
    expect(
      renderText("{usuario} te mandei no Direct", { username: null }),
    ).toBe("te mandei no Direct");
  });
  it("aponta variável desconhecida", () => {
    expect(unknownVariables("Oi {nome}, {usuario}")).toEqual(["{nome}"]);
    const g: FlowGraph = {
      nodes: [
        trig,
        n("k", "keyword", { keywords: ["quero"], match: "contains" }),
        n("m", "message", { text: "Oi {nome}" }),
      ],
      edges: [e("t", "k"), e("k", "m", "match")],
    };
    expect(
      validateGraph(g).some(
        (i) => i.level === "warning" && /\{nome\}/.test(i.message),
      ),
    ).toBe(true);
  });
});

describe("várias palavras-chave", () => {
  const router = n("r", "router", {
    match: "contains",
    routes: [
      { keywords: ["quero", "eu quero"] },
      { keywords: ["preço", "valor"] },
    ],
  });
  const graph: FlowGraph = {
    nodes: [
      trig,
      router,
      n("a", "message", { text: "Ebook: https://a.com" }),
      n("b", "message", { text: "Preços: https://b.com" }),
      n("fim", "end", {}),
    ],
    edges: [
      e("t", "r"),
      e("r", "a", "route_0"),
      e("r", "b", "route_1"),
      e("r", "fim", "no_match"),
    ],
  };
  it("cada grupo tem sua saída, mais 'Nenhuma'", () => {
    expect(handlesFor(router).map((h) => h.label)).toEqual([
      "quero",
      "preço",
      "Nenhuma",
    ]);
  });
  it("vale o primeiro grupo que bater; acentos não importam", () => {
    expect(matchRoute("QUERO saber o preco", router.config as never)).toBe(0);
    expect(matchRoute("qual o valor?", router.config as never)).toBe(1);
    expect(matchRoute("lindo", router.config as never)).toBe(-1);
  });
  it("simulação segue o grupo certo", () => {
    const r = simulate(
      graph,
      "Qual o preço?",
      { tags: [], status: "new", source: "comment" },
      {},
    );
    expect(r.steps.some((s) => s.text.includes("Preços"))).toBe(true);
    expect(r.steps.some((s) => s.text.includes("Ebook"))).toBe(false);
  });
  it("valida grupos vazios, poucos grupos e palavra repetida", () => {
    const bad = structuredClone(graph);
    (bad.nodes[1].config as { routes: { keywords: string[] }[] }).routes = [
      { keywords: ["quero"] },
    ];
    expect(
      validateGraph(bad).some((i) => /Entre 2 e 6 grupos/.test(i.message)),
    ).toBe(true);
    const dup = structuredClone(graph);
    (dup.nodes[1].config as { routes: { keywords: string[] }[] }).routes = [
      { keywords: ["quero"] },
      { keywords: [" "] },
      { keywords: ["Quero"] },
    ];
    const issues = validateGraph(dup);
    expect(
      issues.some((i) => /Grupo 2 sem palavra-chave/.test(i.message)),
    ).toBe(true);
    expect(
      issues.some(
        (i) => i.level === "warning" && /mais de um grupo/.test(i.message),
      ),
    ).toBe(true);
  });
});

describe("botão de link", () => {
  const withButton = (button: unknown, text = "Aqui está") =>
    ({
      nodes: [
        trig,
        n("k", "keyword", { keywords: ["quero"], match: "contains" }),
        n("m", "message", { text, button }),
      ],
      edges: [e("t", "k"), e("k", "m", "match")],
    }) as FlowGraph;
  const errs = (g: FlowGraph) =>
    validateGraph(g)
      .filter((i) => i.level === "error")
      .map((i) => i.message);
  it("exige título até 20 caracteres e link https", () => {
    expect(
      errs(withButton({ title: "Acessar", url: "https://site.com/x" })),
    ).toEqual([]);
    expect(
      errs(withButton({ title: "", url: "https://site.com" })).join(),
    ).toMatch(/texto do botão/);
    expect(
      errs(
        withButton({
          title: "Um texto bem comprido demais",
          url: "https://site.com",
        }),
      ).join(),
    ).toMatch(/20 caracteres/);
    expect(
      errs(withButton({ title: "Ok", url: "http://site.com" })).join(),
    ).toMatch(/https/);
    expect(
      errs(
        withButton({ title: "Ok", url: "https://site.com" }, "x".repeat(700)),
      ).join(),
    ).toMatch(/640/);
  });

  it("Meta recusa o modelo de botão: manda como texto com o link (sem perder a resposta privada)", async () => {
    vi.resetModules();
    const calls: unknown[] = [];
    vi.doMock("@/lib/meta/graph", async (orig) => {
      const real = await orig<typeof import("@/lib/meta/graph")>();
      return {
        ...real,
        graphPost: vi.fn(
          async (
            _p: string,
            _t: string,
            body: { message: Record<string, unknown> },
          ) => {
            calls.push(body.message);
            if (body.message.attachment)
              throw new real.GraphError("Invalid parameter", 400, 100);
            return { message_id: "mid-1" };
          },
        ),
      };
    });
    const { metaMessenger } = await import("@/lib/engine/messenger-meta");
    const r = await metaMessenger.send(
      "IG",
      "T",
      { comment_id: "C" },
      "Oi",
      undefined,
      { title: "Acessar", url: "https://a.com" },
    );
    expect(r).toEqual({ messageId: "mid-1", fellBack: true });
    expect(calls[1]).toEqual({ text: "Oi\n\nAcessar: https://a.com" });
    vi.doUnmock("@/lib/meta/graph");
  });

  it("limite da Meta no botão NÃO tenta de novo como texto (iria gastar cota e ser recusado)", async () => {
    vi.resetModules();
    let n = 0;
    vi.doMock("@/lib/meta/graph", async (orig) => {
      const real = await orig<typeof import("@/lib/meta/graph")>();
      return {
        ...real,
        graphPost: vi.fn(async () => {
          n++;
          throw new real.GraphError("limit", 400, 4);
        }),
      };
    });
    const { metaMessenger } = await import("@/lib/engine/messenger-meta");
    await expect(
      metaMessenger.send("IG", "T", { comment_id: "C" }, "Oi", undefined, {
        title: "Acessar",
        url: "https://a.com",
      }),
    ).rejects.toThrow();
    expect(n).toBe(1);
    vi.doUnmock("@/lib/meta/graph");
  });
});
