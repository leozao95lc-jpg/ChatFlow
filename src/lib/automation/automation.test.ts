import { describe, expect, it } from "vitest";
import { matchKeywords } from "./keyword";
import { hasErrors, validateGraph, type Issue } from "./validate";
import { simulate } from "./simulate";
import { templateGraph } from "./templates";
import { PLACEHOLDER_LINK, type FlowEdge, type FlowGraph, type FlowNode, type NodeType } from "./types";

const node = <T extends NodeType>(key: string, type: T, config: FlowNode<T>["config"]): FlowNode =>
  ({ key, type, config, x: 0, y: 0 }) as FlowNode;
const edge = (source: string, target: string, handle = "next"): FlowEdge => ({ source, target, handle });
const errors = (g: FlowGraph) => validateGraph(g).filter((i) => i.level === "error");
const has = (issues: Issue[], text: RegExp, key?: string) => issues.some((i) => text.test(i.message) && (key === undefined || i.nodeKey === key));

const trig = (event: "comment" | "direct" = "comment") => node("t", "trigger", { event, accountId: null, mediaIds: [] });
const kw = node("k", "keyword", { keywords: ["quero"], match: "contains" });
const msg = (key: string, text = "Oi") => node(key, "message", { text });

describe("palavra-chave", () => {
  const c = { keywords: ["Quero", "eu quero"], match: "contains" as const };
  it("ignora maiúsculas e acentos e exige a palavra inteira", () => {
    expect(matchKeywords("QUÉRO!!", c)).toBe(true);
    expect(matchKeywords("me manda, quero sim", c)).toBe(true);
    expect(matchKeywords("querosene", c)).toBe(false);
    expect(matchKeywords("", c)).toBe(false);
  });
  it("modos exato e começa com", () => {
    expect(matchKeywords("quero", { keywords: ["quero"], match: "exact" })).toBe(true);
    expect(matchKeywords("quero sim", { keywords: ["quero"], match: "exact" })).toBe(false);
    expect(matchKeywords("quero sim", { keywords: ["quero"], match: "starts_with" })).toBe(true);
  });
});

describe("modelo Comentário QUERO → link", () => {
  const { graph } = templateGraph("comment_link");
  it("só não publica por causa do link de exemplo", () => {
    const errs = errors(graph);
    expect(errs).toHaveLength(1);
    expect(errs[0].message).toMatch(/link de exemplo/);
  });
  it("com o link trocado, fica sem erros", () => {
    const g = structuredClone(graph);
    const link = g.nodes.find((n) => n.key === "link")!;
    (link.config as { button: { url: string } }).button.url = "https://exemplo.com/material";
    expect(hasErrors(validateGraph(g))).toBe(false);
  });
  it("simulação: comentário com QUERO percorre o caminho completo", () => {
    const g = structuredClone(graph);
    const r = simulate(g, "Quero!", { tags: [], status: "new", source: "comment", username: "maria" }, {});
    expect(r.pending).toBeNull();
    expect(r.steps.map((s) => s.text)).toEqual([
      'Comentário recebido: "Quero!"',
      "Palavra-chave encontrada (quero)",
      expect.stringMatching(/^Resposta pública no comentário: "@maria te mandei no Direct! 📩" \(uma de 3/),
      `Resposta privada ao comentário: "Oi @maria! Aqui está o material que você pediu 👇" [botão "Acessar" → ${PLACEHOLDER_LINK}]`,
      'Etiqueta "lead" adicionada',
      "Fim do fluxo",
    ]);
  });
  it("simulação: comentário sem a palavra termina sem enviar", () => {
    const r = simulate(graph, "que lindo", { tags: [], status: "new", source: "comment" }, {});
    expect(r.steps.some((s) => s.tone === "send")).toBe(false);
  });
});

describe("estrutura", () => {
  it("exige gatilho único e conectado, sem blocos soltos nem laços", () => {
    expect(has(errors({ nodes: [msg("m")], edges: [] }), /Adicione um bloco de Gatilho/)).toBe(true);
    expect(has(errors({ nodes: [trig()], edges: [] }), /Conecte o Gatilho/)).toBe(true);
    expect(has(errors({ nodes: [trig(), kw, msg("solto")], edges: [edge("t", "k")] }), /Bloco solto/, "solto")).toBe(true);
    const loop = { nodes: [trig("direct"), msg("a"), msg("b")], edges: [edge("t", "a"), edge("a", "b"), edge("b", "a")] };
    expect(has(errors(loop), /laço/)).toBe(true);
  });
  it("uma saída liga a um só bloco; gatilho não recebe conexão", () => {
    const g = { nodes: [trig("direct"), msg("a"), msg("b")], edges: [edge("t", "a"), edge("t", "b")] };
    expect(has(errors(g), /único bloco/, "t")).toBe(true);
    const g2 = { nodes: [trig("direct"), msg("a")], edges: [edge("t", "a"), edge("a", "t")] };
    expect(has(errors(g2), /não pode receber/)).toBe(true);
  });
  it("avisa (sem bloquear) quando não há palavra-chave num fluxo de comentário", () => {
    const issues = validateGraph({ nodes: [trig(), msg("m")], edges: [edge("t", "m")] });
    expect(hasErrors(issues)).toBe(false);
    expect(has(issues, /TODO comentário/)).toBe(true);
  });
});

describe("IA desativada", () => {
  it("fluxo com bloco de IA não pode ser publicado", () => {
    const g = { nodes: [trig("direct"), node("ai", "ai", { instructions: "" })], edges: [edge("t", "ai")] };
    expect(errors(g).some((i) => i.message.includes("IA está desativado"))).toBe(true);
  });
});

describe("regras de mensagens da Meta", () => {
  it("comentário: segunda mensagem sem resposta do contato é bloqueada", () => {
    const g = { nodes: [trig(), kw, msg("m1"), msg("m2")], edges: [edge("t", "k"), edge("k", "m1", "match"), edge("m1", "m2")] };
    expect(has(errors(g), /depois da resposta privada/, "m2")).toBe(true);
  });
  it("comentário: depois que o contato toca num botão, pode enviar de novo", () => {
    const btn = node("b", "button", { text: "Quer o link?", options: ["Sim"], timeoutHours: 23 });
    const g = { nodes: [trig(), kw, btn, msg("m2")], edges: [edge("t", "k"), edge("k", "b", "match"), edge("b", "m2", "option_0")] };
    expect(hasErrors(validateGraph(g))).toBe(false);
  });
  it("comentário: sem resposta ao botão, não pode enviar outra mensagem", () => {
    const btn = node("b", "button", { text: "Quer o link?", options: ["Sim"], timeoutHours: 23 });
    const g = { nodes: [trig(), kw, btn, msg("m2")], edges: [edge("t", "k"), edge("k", "b", "match"), edge("b", "m2", "no_reply")] };
    expect(has(errors(g), /depois da resposta privada/, "m2")).toBe(true);
  });
  it("Direct: esperas somando 24 h ou mais bloqueiam o envio seguinte", () => {
    const w = (k: string) => node(k, "wait", { amount: 12, unit: "hours" });
    const g = { nodes: [trig("direct"), w("w1"), w("w2"), msg("m")], edges: [edge("t", "w1"), edge("w1", "w2"), edge("w2", "m")] };
    expect(has(errors(g), /24 h/, "m")).toBe(true);
    const ok = { nodes: [trig("direct"), w("w1"), msg("m")], edges: [edge("t", "w1"), edge("w1", "m")] };
    expect(hasErrors(validateGraph(ok))).toBe(false);
  });
  it("espera acima de 23 h é recusada no próprio bloco", () => {
    const g = { nodes: [trig("direct"), node("w", "wait", { amount: 30, unit: "hours" })], edges: [edge("t", "w")] };
    expect(has(errors(g), /Espera máxima/, "w")).toBe(true);
  });
  it("responder comentário em fluxo de Direct é recusado", () => {
    const g = { nodes: [trig("direct"), node("c", "comment", { replies: ["oi"] })], edges: [edge("t", "c")] };
    expect(has(errors(g), /só funciona com gatilho de comentário/, "c")).toBe(true);
  });
  it("botões: limites do Instagram", () => {
    const big = node("b", "button", { text: "x", options: Array.from({ length: 14 }, (_, i) => `op${i}`), timeoutHours: 23 });
    expect(has(errors({ nodes: [trig("direct"), big], edges: [edge("t", "b")] }), /Entre 1 e 13/)).toBe(true);
    const long = node("b", "button", { text: "x", options: ["texto grande demais para botão"], timeoutHours: 23 });
    expect(has(errors({ nodes: [trig("direct"), long], edges: [edge("t", "b")] }), /20 caracteres/)).toBe(true);
  });
});

describe("simulação interativa", () => {
  it("para no botão e continua com a escolha", () => {
    const btn = node("b", "button", { text: "Quer o link?", options: ["Sim", "Não"], timeoutHours: 23 });
    const g = { nodes: [trig("direct"), btn, msg("m", "Aqui!"), node("e", "end", {})], edges: [edge("t", "b"), edge("b", "m", "option_0"), edge("m", "e")] };
    const first = simulate(g, "oi", { tags: [], status: "new", source: "direct" }, {});
    expect(first.pending?.options.map((o) => o.label)).toEqual(["Sim", "Não", "Sem resposta"]);
    const second = simulate(g, "oi", { tags: [], status: "new", source: "direct" }, { b: "option_0" });
    expect(second.pending).toBeNull();
    expect(second.steps.map((s) => s.text)).toContain('Mensagem no Direct: "Aqui!"');
  });
  it("condição usa as etiquetas do contato de teste", () => {
    const cond = node("c", "condition", { rule: "has_tag", value: "VIP" });
    const g = { nodes: [trig("direct"), cond, msg("sim"), msg("nao")], edges: [edge("t", "c"), edge("c", "sim", "true"), edge("c", "nao", "false")] };
    const texts = (tags: string[]) => simulate(g, "oi", { tags, status: "new", source: "direct" }, {}).steps.map((s) => s.text);
    expect(texts(["vip"])).toContain("Condição: sim");
    expect(texts([])).toContain("Condição: não");
  });
});
