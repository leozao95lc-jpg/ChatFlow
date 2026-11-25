import { isNodeType, LIMITS, type FlowEdge, type FlowGraph, type FlowNode, type TriggerConfig } from "./types";

/**
 * Confere a FORMA do que chega do navegador antes de gravar (o editor roda no
 * cliente e não é confiável). As regras de negócio ficam em validateGraph.
 */
export class GraphShapeError extends Error {}

const KEY_RE = /^[a-z0-9_-]{1,40}$/i;
const MAX_JSON = 100_000;

export function sanitizeGraph(raw: unknown): FlowGraph {
  if (!raw || typeof raw !== "object") throw new GraphShapeError("Fluxo inválido.");
  const { nodes, edges } = raw as { nodes?: unknown; edges?: unknown };
  if (!Array.isArray(nodes) || !Array.isArray(edges)) throw new GraphShapeError("Fluxo inválido.");
  if (nodes.length > LIMITS.maxNodes) throw new GraphShapeError(`Máximo de ${LIMITS.maxNodes} blocos.`);
  if (edges.length > LIMITS.maxNodes * 14) throw new GraphShapeError("Conexões demais.");
  if (JSON.stringify(raw).length > MAX_JSON) throw new GraphShapeError("Fluxo grande demais.");

  const keys = new Set<string>();
  const cleanNodes: FlowNode[] = nodes.map((n) => {
    const o = (n ?? {}) as Record<string, unknown>;
    if (typeof o.key !== "string" || !KEY_RE.test(o.key)) throw new GraphShapeError("Identificador de bloco inválido.");
    if (keys.has(o.key)) throw new GraphShapeError("Blocos com identificador repetido.");
    keys.add(o.key);
    if (!isNodeType(o.type)) throw new GraphShapeError("Tipo de bloco desconhecido.");
    if (!o.config || typeof o.config !== "object" || Array.isArray(o.config)) throw new GraphShapeError("Configuração de bloco inválida.");
    const x = Number(o.x);
    const y = Number(o.y);
    return {
      key: o.key,
      type: o.type,
      config: o.config as FlowNode["config"],
      x: Number.isFinite(x) ? Math.round(x) : 0,
      y: Number.isFinite(y) ? Math.round(y) : 0,
    };
  });

  const seen = new Set<string>();
  const cleanEdges: FlowEdge[] = [];
  for (const e of edges) {
    const o = (e ?? {}) as Record<string, unknown>;
    if (typeof o.source !== "string" || typeof o.target !== "string") throw new GraphShapeError("Conexão inválida.");
    if (!keys.has(o.source) || !keys.has(o.target)) throw new GraphShapeError("Conexão com bloco inexistente.");
    const handle = o.handle == null || o.handle === "" ? "next" : String(o.handle);
    if (!KEY_RE.test(handle)) throw new GraphShapeError("Saída inválida.");
    const id = `${o.source}|${handle}|${o.target}`;
    if (seen.has(id)) continue; // conexão repetida: ignora
    seen.add(id);
    cleanEdges.push({ source: o.source, target: o.target, handle });
  }
  return { nodes: cleanNodes, edges: cleanEdges };
}

/** Configuração do gatilho (vai também para a tabela automations, usada pelo motor para achar o fluxo). */
export function triggerOf(graph: FlowGraph): TriggerConfig {
  const t = graph.nodes.find((n) => n.type === "trigger");
  const c = (t?.config ?? {}) as Partial<TriggerConfig>;
  return {
    event: c.event === "direct" ? "direct" : "comment",
    accountId: typeof c.accountId === "string" && c.accountId ? c.accountId : null,
    mediaIds: Array.isArray(c.mediaIds) ? c.mediaIds.filter((m): m is string => typeof m === "string").slice(0, 50) : [],
  };
}
