import { describe, expect, it } from "vitest";
import { buildSimpleGraph, graphToSimple, type SimpleConfig } from "./simple";
import { matchKeywords } from "./keyword";
import { templateGraph } from "./templates";
import { hasErrors, validateGraph } from "./validate";
import { simulate } from "./simulate";

const base: SimpleConfig = {
  accountId: null,
  mediaIds: [],
  keywords: ["quero", "eu quero"],
  replies: ["{usuario} te mandei no Direct!"],
  message: "Oi {usuario}! Aqui está 👇",
  buttonTitle: "Acessar",
  link: "https://site.com/ebook",
  tag: "lead",
};

describe("modo simples", () => {
  it("formulário → fluxo → formulário devolve o mesmo", () => {
    expect(graphToSimple(buildSimpleGraph(base))).toEqual(base);
    const semExtras = { ...base, replies: [], tag: "" };
    expect(graphToSimple(buildSimpleGraph(semExtras))).toEqual(semExtras);
    expect(graphToSimple(buildSimpleGraph({ ...base, mediaIds: ["M1", "M2"] }))?.mediaIds).toEqual(["M1", "M2"]);
  });

  it("nova automação abre no modo simples", () => {
    expect(graphToSimple(templateGraph("comment_link").graph)).not.toBeNull();
  });

  it("fluxo mexido no editor avançado não abre no simples (não perde nada)", () => {
    const g = buildSimpleGraph(base);
    g.nodes.push({ key: "espera", type: "wait", config: { hours: 1 } as never, x: 0, y: 0 });
    g.edges = g.edges.map((e) => (e.source === "link" ? { ...e, target: "espera" } : e));
    g.edges.push({ source: "espera", target: "etiqueta", handle: "next" });
    expect(graphToSimple(g)).toBeNull();
    expect(graphToSimple(templateGraph("blank").graph)).toBeNull();
  });

  it("formulário completo publica sem erros; link vazio ou de exemplo bloqueia", () => {
    expect(hasErrors(validateGraph(buildSimpleGraph(base)))).toBe(false);
    expect(hasErrors(validateGraph(buildSimpleGraph({ ...base, link: "" })))).toBe(true);
    expect(hasErrors(validateGraph(templateGraph("comment_link").graph))).toBe(true);
    expect(hasErrors(validateGraph(buildSimpleGraph({ ...base, keywords: [] })))).toBe(true);
  });

  it("letras esticadas, maiúsculas e acentos contam; palavra diferente não", () => {
    const cfg = { keywords: ["quero"], match: "contains" as const, stretch: true };
    for (const t of ["QUERO", "Querooo!!", "queeeroo", "eu QUÉRO sim"]) expect(matchKeywords(t, cfg)).toBe(true);
    for (const t of ["querosene", "que lindo"]) expect(matchKeywords(t, cfg)).toBe(false);
    // Sem a opção (editor avançado antigo), continua exigindo a palavra exata.
    expect(matchKeywords("querooo", { keywords: ["quero"], match: "contains" })).toBe(false);
  });

  it("simulação do formulário manda resposta pública, mensagem com botão e etiqueta", () => {
    const r = simulate(buildSimpleGraph(base), "Querooo", { tags: [], status: "new", source: "comment", username: "ana" }, {});
    const texts = r.steps.map((s) => s.text).join("\n");
    expect(texts).toContain('"@ana te mandei no Direct!"');
    expect(texts).toContain('[botão "Acessar" → https://site.com/ebook]');
    expect(texts).toContain('Etiqueta "lead"');
  });
});
