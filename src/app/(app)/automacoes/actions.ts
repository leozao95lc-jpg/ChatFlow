"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import type { SupabaseClient } from "@supabase/supabase-js";
import { getContext } from "@/lib/workspace";
import { GraphShapeError, sanitizeGraph, triggerOf } from "@/lib/automation/sanitize";
import { hasErrors, validateGraph, type Issue } from "@/lib/automation/validate";
import { templateGraph, type TemplateId } from "@/lib/automation/templates";
import type { FlowGraph } from "@/lib/automation/types";
import { loadDraft } from "@/lib/automation/load";
import { ensureRoom } from "@/lib/limits";

export type SaveResult = { ok: boolean; message: string | null; savedAt?: string };
export type PublishResult = { ok: boolean; message: string | null; issues?: Issue[]; version?: number };

const isUuid = (v: string) => /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(v);

async function saveGraph(db: SupabaseClient, id: string, name: string, graph: FlowGraph) {
  const trigger = triggerOf(graph);
  // A conta escolhida no gatilho precisa ser do workspace (o RLS só mostra as do usuário).
  let accountId = trigger.accountId;
  if (accountId) {
    const { data } = await db.from("connected_accounts").select("id").eq("id", accountId).maybeSingle();
    if (!data) accountId = null;
  }
  const { error } = await db.rpc("save_automation_graph", {
    p_automation: id,
    p_name: name,
    p_nodes: graph.nodes,
    p_edges: graph.edges,
    p_trigger_type: trigger.event,
    p_trigger_config: { ...trigger, accountId },
    p_account: accountId,
  });
  return error;
}

export async function createAutomation(template: TemplateId): Promise<void> {
  const { supabase, workspace, user, plan } = await getContext();
  const room = await ensureRoom(supabase, workspace.id, plan, "automacoes");
  if (!room.allowed) throw new Error(room.message ?? "Limite do plano atingido.");
  const t = templateGraph(template === "blank" ? "blank" : "comment_link");
  const { data, error } = await supabase
    .from("automations")
    .insert({
      workspace_id: workspace.id,
      name: t.name,
      status: "draft",
      trigger_type: t.triggerConfig.event,
      trigger_config: t.triggerConfig,
      created_by: user.id,
    })
    .select("id")
    .single();
  if (error || !data) throw new Error("Não foi possível criar a automação.");
  const err = await saveGraph(supabase, data.id, t.name, t.graph);
  if (err) throw new Error("Não foi possível montar o modelo.");
  redirect(`/automacoes/${data.id}`);
}

export async function saveAutomation(id: string, name: string, rawGraph: unknown): Promise<SaveResult> {
  if (!isUuid(id)) return { ok: false, message: "Automação inválida." };
  const cleanName = String(name ?? "").trim();
  if (!cleanName || cleanName.length > 120) return { ok: false, message: "Nome entre 1 e 120 caracteres." };
  let graph: FlowGraph;
  try {
    graph = sanitizeGraph(rawGraph);
  } catch (err) {
    return { ok: false, message: err instanceof GraphShapeError ? err.message : "Fluxo inválido." };
  }
  const { supabase } = await getContext();
  const error = await saveGraph(supabase, id, cleanName, graph);
  if (error) return { ok: false, message: error.code === "P0002" ? "Automação não encontrada." : "Não foi possível salvar." };
  revalidatePath("/automacoes");
  return { ok: true, message: null, savedAt: new Date().toISOString() };
}

/** Valida o rascunho JÁ SALVO no servidor (não o que o navegador diz) e publica. */
export async function publishAutomation(id: string): Promise<PublishResult> {
  if (!isUuid(id)) return { ok: false, message: "Automação inválida." };
  const { supabase } = await getContext();
  const graph = await loadDraft(supabase, id);
  const issues = validateGraph(graph);
  if (hasErrors(issues)) {
    return { ok: false, message: "Corrija os erros antes de publicar.", issues };
  }
  const { data, error } = await supabase.rpc("publish_automation", { p_automation: id });
  if (error) return { ok: false, message: error.code === "P0002" ? "Automação não encontrada." : "Não foi possível publicar." };
  revalidatePath("/automacoes");
  revalidatePath(`/automacoes/${id}`);
  return { ok: true, message: null, version: data as number, issues };
}

export async function setAutomationStatus(id: string, status: "active" | "paused"): Promise<SaveResult> {
  if (!isUuid(id)) return { ok: false, message: "Automação inválida." };
  const { supabase } = await getContext();
  const { data, error } = await supabase.from("automations").update({ status }).eq("id", id).select("id");
  if (error?.code === "23514") return { ok: false, message: "Publique a automação antes de ativar." };
  if (error || !data?.length) return { ok: false, message: "Não foi possível mudar o status." };
  revalidatePath("/automacoes");
  revalidatePath(`/automacoes/${id}`);
  return { ok: true, message: null };
}

export async function duplicateAutomation(id: string): Promise<void> {
  if (!isUuid(id)) throw new Error("Automação inválida.");
  const { supabase, workspace, user, plan } = await getContext();
  const room = await ensureRoom(supabase, workspace.id, plan, "automacoes");
  if (!room.allowed) throw new Error(room.message ?? "Limite do plano atingido.");
  const { data: original } = await supabase
    .from("automations")
    .select("name, trigger_type, trigger_config, account_id")
    .eq("id", id)
    .maybeSingle();
  if (!original) throw new Error("Automação não encontrada.");
  const name = `${original.name} (cópia)`.slice(0, 120);
  const { data, error } = await supabase
    .from("automations")
    .insert({ workspace_id: workspace.id, name, status: "draft", trigger_type: original.trigger_type, trigger_config: original.trigger_config, account_id: original.account_id, created_by: user.id })
    .select("id")
    .single();
  if (error || !data) throw new Error("Não foi possível duplicar.");
  const graph = await loadDraft(supabase, id);
  await saveGraph(supabase, data.id, name, graph);
  revalidatePath("/automacoes");
  redirect(`/automacoes/${data.id}`);
}

export async function deleteAutomation(id: string): Promise<SaveResult> {
  if (!isUuid(id)) return { ok: false, message: "Automação inválida." };
  const { supabase } = await getContext();
  const { data, error } = await supabase.from("automations").delete().eq("id", id).select("id");
  if (error || !data?.length) return { ok: false, message: "Não foi possível excluir." };
  revalidatePath("/automacoes");
  return { ok: true, message: null };
}

const USERNAME_RE = /^[a-z0-9._]{1,30}$/;

/** Modo de teste: vale na hora (não precisa publicar). */
export async function updateTestMode(id: string, enabled: boolean, usernames: string[]): Promise<SaveResult> {
  if (!isUuid(id)) return { ok: false, message: "Automação inválida." };
  const list = [...new Set(usernames.map((u) => u.trim().replace(/^@/, "").toLowerCase()).filter(Boolean))];
  if (list.length > 20) return { ok: false, message: "Máximo de 20 contas de teste." };
  const bad = list.find((u) => !USERNAME_RE.test(u));
  if (bad) return { ok: false, message: `Usuário inválido: @${bad}` };
  if (enabled && list.length === 0) return { ok: false, message: "Informe pelo menos uma conta de teste (ex.: sua segunda conta)." };
  const { supabase } = await getContext();
  const { data, error } = await supabase.from("automations").update({ test_mode: enabled, test_usernames: list }).eq("id", id).select("id");
  if (error || !data?.length) return { ok: false, message: "Não foi possível salvar." };
  revalidatePath("/automacoes");
  revalidatePath(`/automacoes/${id}`);
  return { ok: true, message: enabled ? "Modo de teste salvo." : "Liberada para todos." };
}

export type MediaItem = { id: string; caption: string; type: string; timestamp: string; permalink: string | null; thumbnail: string | null };

/** Publicações recentes da conta, para escolher onde o gatilho de comentário vale. */
export async function listRecentMedia(accountId: string | null): Promise<{ ok: boolean; message: string | null; items: MediaItem[] }> {
  const { supabase, workspace } = await getContext();
  let q = supabase.from("connected_accounts").select("id").eq("workspace_id", workspace.id).eq("status", "active").order("created_at").limit(1);
  if (accountId && isUuid(accountId)) q = supabase.from("connected_accounts").select("id").eq("id", accountId).limit(1);
  const { data: acc } = await q.maybeSingle();
  if (!acc) return { ok: false, message: "Nenhuma conta conectada ativa.", items: [] };

  const { SupabaseRepo } = await import("@/lib/engine/repo-supabase");
  const { createAdminClient } = await import("@/lib/supabase/admin");
  const cred = await new SupabaseRepo(createAdminClient()).accountCredentials(acc.id as string);
  if (!cred) return { ok: false, message: "Conta sem token válido.", items: [] };
  try {
    const { graphGet } = await import("@/lib/meta/graph");
    const r = await graphGet<{ data?: { id: string; caption?: string; media_product_type?: string; media_type?: string; timestamp: string; permalink?: string; thumbnail_url?: string; media_url?: string }[] }>(
      `/${cred.igUserId}/media`,
      cred.token,
      { fields: "id,caption,media_type,media_product_type,timestamp,permalink,thumbnail_url,media_url", limit: "24" },
    );
    return {
      ok: true,
      message: null,
      items: (r.data ?? []).map((m) => ({
        id: m.id,
        caption: (m.caption ?? "").slice(0, 120),
        type: m.media_product_type === "REELS" ? "Reel" : m.media_type === "CAROUSEL_ALBUM" ? "Carrossel" : m.media_type === "VIDEO" ? "Vídeo" : "Post",
        timestamp: m.timestamp,
        permalink: m.permalink ?? null,
        thumbnail: m.thumbnail_url ?? (m.media_type === "IMAGE" ? m.media_url ?? null : null),
      })),
    };
  } catch (err) {
    return { ok: false, message: `Não foi possível buscar as publicações: ${err instanceof Error ? err.message : "erro"}`, items: [] };
  }
}
