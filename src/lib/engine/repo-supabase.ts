import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import { decryptToken } from "@/lib/crypto/token";
import type { FlowGraph } from "@/lib/automation/types";
import type { ActiveAutomation, DispatchEvent, Execution, ExecutionContext, ExecutionPatch, Repo, StepLog } from "./types";

/** Implementação do Repo do motor sobre o Supabase (service role: roda sem usuário logado). */

type Json = Record<string, unknown>;
const obj = (v: unknown): Json => (v && typeof v === "object" ? (v as Json) : {});
const str = (v: unknown): string | null => (typeof v === "string" || typeof v === "number" ? String(v) : null);

type ExecRow = {
  id: string; workspace_id: string; automation_id: string; automation_version: number; account_id: string;
  contact_id: string; current_node_key: string | null; context: ExecutionContext; step_count: number; waiting_for: "reply" | "timer" | null;
};
const toExecution = (r: ExecRow): Execution => ({
  id: r.id, workspaceId: r.workspace_id, automationId: r.automation_id, automationVersion: r.automation_version,
  accountId: r.account_id, contactId: r.contact_id, currentNodeKey: r.current_node_key, context: r.context,
  stepCount: r.step_count, waitingFor: r.waiting_for,
});

function fail(what: string, error: { message: string } | null): never {
  throw new Error(`${what}: ${error?.message ?? "erro desconhecido"}`);
}

export class SupabaseRepo implements Repo {
  constructor(private db: SupabaseClient) {}

  async claimEventsForDispatch(max: number): Promise<DispatchEvent[]> {
    const { data, error } = await this.db.rpc("claim_events_for_dispatch", { max_events: max });
    if (error) fail("Eventos", error);
    return (data as Json[]).map((r) => {
      const payload = obj(r.payload);
      const raw = obj(payload.raw);
      const value = obj(raw.value); // comentário (formato "changes")
      const message = obj(raw.message); // Direct pelo webhook
      return {
        id: String(r.id),
        workspaceId: String(r.workspace_id),
        accountIgId: String(r.account_ig_id),
        contactId: str(r.contact_id),
        kind: String(r.kind),
        isEcho: r.is_echo === true,
        text: str(payload.text),
        commentId: r.kind === "comentario" ? str(value.id) : null,
        mediaId: r.kind === "comentario" ? str(obj(value.media).id) : null,
        quickReplyPayload: str(obj(message.quick_reply).payload),
        occurredAt: String(r.occurred_at),
      };
    });
  }

  async claimDueExecutions(max: number) {
    const { data, error } = await this.db.rpc("claim_due_executions", { max_executions: max });
    if (error) fail("Execuções vencidas", error);
    return (data as ExecRow[]).map(toExecution);
  }

  async claimWaitingReply(contactId: string) {
    const { data, error } = await this.db.rpc("claim_waiting_reply", { p_contact: contactId });
    if (error) fail("Execução em espera", error);
    const row = (data as ExecRow[])[0];
    return row ? toExecution(row) : null;
  }

  async accountByIgId(workspaceId: string, igUserId: string) {
    const { data } = await this.db
      .from("connected_accounts")
      .select("id, workspace_id, ig_user_id")
      .eq("workspace_id", workspaceId)
      .eq("ig_user_id", igUserId)
      .eq("status", "active")
      .maybeSingle();
    return data ? { id: data.id as string, workspaceId: data.workspace_id as string, igUserId: data.ig_user_id as string } : null;
  }

  async activeAutomations(workspaceId: string, triggerType: "comment" | "direct"): Promise<ActiveAutomation[]> {
    const { data, error } = await this.db
      .from("automations")
      .select("id, workspace_id, name, account_id, trigger_type, trigger_config, published_version, test_mode, test_usernames")
      .eq("workspace_id", workspaceId)
      .eq("status", "active")
      .eq("trigger_type", triggerType)
      .not("published_version", "is", null)
      .order("created_at");
    if (error) fail("Automações", error);
    return (data ?? []).map((a) => ({
      id: a.id, workspaceId: a.workspace_id, name: a.name, accountId: a.account_id, triggerType: a.trigger_type,
      triggerConfig: a.trigger_config, publishedVersion: a.published_version, testMode: a.test_mode, testUsernames: a.test_usernames ?? [],
    }));
  }

  async automationIsActive(automationId: string) {
    const { data } = await this.db.from("automations").select("status").eq("id", automationId).maybeSingle();
    return data?.status === "active";
  }

  async versionGraph(automationId: string, version: number): Promise<FlowGraph | null> {
    const { data } = await this.db
      .from("automation_versions")
      .select("graph")
      .eq("automation_id", automationId)
      .eq("version", version)
      .maybeSingle();
    if (!data) return null;
    const g = data.graph as { nodes: FlowGraph["nodes"]; edges: FlowGraph["edges"] };
    return { nodes: g.nodes.map((n) => ({ ...n, x: 0, y: 0 })), edges: g.edges };
  }

  async hasRecentExecution(automationId: string, contactId: string, sinceIso: string, mediaId: string | null) {
    let q = this.db
      .from("automation_executions")
      .select("id", { count: "exact", head: true })
      .eq("automation_id", automationId)
      .eq("contact_id", contactId)
      .gte("started_at", sinceIso)
      .neq("status", "skipped");
    if (mediaId) q = q.eq("context->>mediaId", mediaId);
    const { count } = await q;
    return (count ?? 0) > 0;
  }

  async createExecution(input: Parameters<Repo["createExecution"]>[0]) {
    const { data, error } = await this.db
      .from("automation_executions")
      .insert({
        workspace_id: input.workspaceId, automation_id: input.automationId, automation_version: input.automationVersion,
        account_id: input.accountId, contact_id: input.contactId, trigger_event_id: input.triggerEventId,
        current_node_key: input.currentNodeKey, context: input.context, status: "running",
        locked_until: new Date(Date.now() + 2 * 60_000).toISOString(),
      })
      .select("id, workspace_id, automation_id, automation_version, account_id, contact_id, current_node_key, context, step_count, waiting_for")
      .single();
    if (error?.code === "23505") return null; // já iniciada para este evento
    if (error) fail("Criar execução", error);
    return toExecution(data as ExecRow);
  }

  async createSkippedExecution(i: Parameters<Repo["createSkippedExecution"]>[0]) {
    const { error } = await this.db.from("automation_executions").insert({
      workspace_id: i.workspaceId, automation_id: i.automationId, automation_version: i.automationVersion, account_id: i.accountId,
      contact_id: i.contactId, trigger_event_id: i.triggerEventId, status: "skipped", error: i.reason, finished_at: new Date().toISOString(),
    });
    if (error && error.code !== "23505") fail("Registrar execução ignorada", error);
  }

  async saveExecution(id: string, p: ExecutionPatch) {
    const row: Json = {};
    if (p.status) row.status = p.status;
    if (p.currentNodeKey !== undefined) row.current_node_key = p.currentNodeKey;
    if (p.context) row.context = p.context;
    if (p.waitingFor !== undefined) row.waiting_for = p.waitingFor;
    if (p.resumeAt !== undefined) row.resume_at = p.resumeAt;
    if (p.error !== undefined) row.error = p.error;
    if (p.stepCount !== undefined) row.step_count = p.stepCount;
    if (p.finished) row.finished_at = new Date().toISOString();
    if (p.status && p.status !== "running") row.locked_until = null;
    const { error } = await this.db.from("automation_executions").update(row).eq("id", id);
    if (error) fail("Salvar execução", error);
  }

  async logStep(workspaceId: string, executionId: string, s: StepLog) {
    await this.db.from("automation_execution_steps").insert({
      workspace_id: workspaceId, execution_id: executionId, node_key: s.nodeKey, node_type: s.nodeType, status: s.status, detail: s.detail.slice(0, 1000),
    });
  }

  async contact(contactId: string) {
    const { data } = await this.db
      .from("contacts")
      .select("id, ig_scoped_id, username, status, source, contact_tags(tags(name))")
      .eq("id", contactId)
      .maybeSingle();
    if (!data) return null;
    const tags = ((data.contact_tags ?? []) as unknown as { tags: { name: string } | null }[]).map((t) => t.tags?.name).filter(Boolean) as string[];
    return { id: data.id, igScopedId: data.ig_scoped_id, username: data.username, status: data.status, source: data.source, tags };
  }

  async conversation(accountId: string, contactId: string) {
    const { data } = await this.db
      .from("conversations")
      .select("id, handler, automation_paused, last_inbound_at, last_team_activity_at")
      .eq("account_id", accountId)
      .eq("contact_id", contactId)
      .maybeSingle();
    return data
      ? { id: data.id, handler: data.handler, automationPaused: data.automation_paused, lastInboundAt: data.last_inbound_at, lastTeamActivityAt: data.last_team_activity_at }
      : null;
  }

  async ensureConversation(workspaceId: string, accountId: string, contactId: string) {
    const existing = await this.conversation(accountId, contactId);
    if (existing) return existing.id;
    await this.db
      .from("conversations")
      .upsert({ workspace_id: workspaceId, account_id: accountId, contact_id: contactId }, { onConflict: "account_id,contact_id", ignoreDuplicates: true });
    const again = await this.conversation(accountId, contactId);
    if (!again) throw new Error("Não foi possível criar a conversa.");
    return again.id;
  }

  async recordAutomationMessage(i: { workspaceId: string; conversationId: string; igMessageId: string | null; text: string; senderType: "automation" | "ai" }) {
    const now = new Date().toISOString();
    const { error } = await this.db.from("messages").insert({
      workspace_id: i.workspaceId, conversation_id: i.conversationId, ig_message_id: i.igMessageId, direction: "outbound",
      sender_type: i.senderType, text: i.text, payload: { via: "chatflow_automation" }, sent_at: now,
    });
    if (error && error.code !== "23505") console.error("[motor] mensagem enviada mas não registrada:", error.message);
    await this.db.from("conversations").update({ last_message_at: now, last_message_preview: i.text.slice(0, 140) }).eq("id", i.conversationId);
  }

  async claimPrivateReply(workspaceId: string, commentId: string, executionId: string) {
    const { error } = await this.db.from("comment_private_replies").insert({ comment_id: commentId, workspace_id: workspaceId, execution_id: executionId });
    if (error?.code === "23505") return false;
    if (error) fail("Reservar resposta privada", error);
    return true;
  }

  async releasePrivateReply(commentId: string) {
    await this.db.from("comment_private_replies").delete().eq("comment_id", commentId);
  }

  async setTag(workspaceId: string, contactId: string, tag: string, add: boolean) {
    const name = tag.trim().toLowerCase();
    if (!name) return;
    let { data: t } = await this.db.from("tags").select("id").eq("workspace_id", workspaceId).eq("name", name).maybeSingle();
    if (!t && add) {
      await this.db.from("tags").upsert({ workspace_id: workspaceId, name }, { onConflict: "workspace_id,name", ignoreDuplicates: true });
      ({ data: t } = await this.db.from("tags").select("id").eq("workspace_id", workspaceId).eq("name", name).maybeSingle());
    }
    if (!t) return;
    if (add) {
      await this.db.from("contact_tags").upsert({ contact_id: contactId, tag_id: t.id, workspace_id: workspaceId }, { onConflict: "contact_id,tag_id", ignoreDuplicates: true });
    } else {
      await this.db.from("contact_tags").delete().eq("contact_id", contactId).eq("tag_id", t.id);
    }
  }

  async setContactField(contactId: string, key: string, value: string) {
    const { data } = await this.db.from("contacts").select("fields").eq("id", contactId).maybeSingle();
    const fields = { ...obj(data?.fields), [key.slice(0, 40)]: value };
    await this.db.from("contacts").update({ fields }).eq("id", contactId);
  }

  async handoff(conversationId: string | null) {
    if (!conversationId) return;
    await this.db.from("conversations").update({ handler: "human", automation_paused: true }).eq("id", conversationId);
  }

  async returnToAutomation(conversationId: string) {
    await this.db.from("conversations").update({ handler: "automation", automation_paused: false, assigned_to: null }).eq("id", conversationId);
  }

  async accountCredentials(accountId: string) {
    const { data } = await this.db
      .from("connected_accounts")
      .select("ig_user_id, status, rate_limited_until, account_credentials(token_encrypted)")
      .eq("id", accountId)
      .maybeSingle();
    const enc = (data?.account_credentials as unknown as { token_encrypted: string } | null)?.token_encrypted;
    if (!data || data.status !== "active" || !enc) return null;
    return { token: decryptToken(enc), igUserId: data.ig_user_id as string, rateLimitedUntil: (data.rate_limited_until as string | null) ?? null };
  }

  async markAccountError(accountId: string, message: string) {
    await this.db.from("connected_accounts").update({ status: "error", last_error: message.slice(0, 500) }).eq("id", accountId);
  }

  async markRateLimited(accountId: string, minMinutes: number, message: string) {
    const { data, error } = await this.db.rpc("mark_rate_limited", { p_account: accountId, p_min_minutes: Math.round(minMinutes), p_message: message });
    if (error) console.error("[motor] mark_rate_limited:", error.message);
    return (data as string | null) ?? null;
  }

  async createTrackedLink(l: Parameters<Repo["createTrackedLink"]>[0]) {
    const { error } = await this.db.from("tracked_links").insert({
      code: l.code,
      workspace_id: l.workspaceId,
      automation_id: l.automationId,
      execution_id: l.executionId,
      contact_id: l.contactId,
      media_id: l.mediaId,
      node_key: l.nodeKey,
      target_url: l.targetUrl,
    });
    if (error) console.error("[motor] link rastreado:", error.message);
    return !error;
  }

  async markLinkSent(code: string) {
    const { error } = await this.db.from("tracked_links").update({ sent_at: new Date().toISOString() }).eq("code", code);
    if (error) console.error("[motor] link enviado:", error.message);
  }

  async clearRateLimit(accountId: string) {
    const { error } = await this.db.rpc("clear_rate_limit", { p_account: accountId });
    if (error) console.error("[motor] clear_rate_limit:", error.message);
  }

  async recentFailures(automationId: string, sinceIso: string) {
    const { count } = await this.db
      .from("automation_executions")
      .select("id", { count: "exact", head: true })
      .eq("automation_id", automationId)
      .eq("status", "failed")
      .gte("started_at", sinceIso);
    return count ?? 0;
  }

  async pauseAutomation(automationId: string, reason: string) {
    const { data } = await this.db.from("automations").update({ status: "paused" }).eq("id", automationId).select("workspace_id").maybeSingle();
    if (data) {
      await this.db.from("audit_logs").insert({
        workspace_id: data.workspace_id, action: "update", entity: "automations", entity_id: automationId, metadata: { status: "paused", motivo: reason },
      });
    }
    console.warn(`[motor] automação ${automationId} pausada: ${reason}`);
  }
}
