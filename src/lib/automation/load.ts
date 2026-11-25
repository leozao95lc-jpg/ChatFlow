import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import type { FlowGraph, NodeType } from "./types";

/** Lê o rascunho salvo (nós e conexões) de uma automação. */
export async function loadDraft(db: SupabaseClient, id: string): Promise<FlowGraph> {
  const [{ data: nodes }, { data: edges }] = await Promise.all([
    db.from("automation_nodes").select("node_key, type, config, position_x, position_y").eq("automation_id", id),
    db.from("automation_edges").select("source_node_key, target_node_key, source_handle").eq("automation_id", id),
  ]);
  return {
    nodes: (nodes ?? []).map((n) => ({
      key: n.node_key as string,
      type: n.type as NodeType,
      config: n.config,
      x: n.position_x as number,
      y: n.position_y as number,
    })),
    edges: (edges ?? []).map((e) => ({
      source: e.source_node_key as string,
      target: e.target_node_key as string,
      handle: (e.source_handle as string | null) ?? "next",
    })),
  };
}

