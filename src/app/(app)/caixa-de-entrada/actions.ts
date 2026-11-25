"use server";

import { revalidatePath } from "next/cache";
import { getContext } from "@/lib/workspace";
import { APP_TIMEZONE } from "@/lib/env";
import { createAdminClient } from "@/lib/supabase/admin";
import { decryptToken } from "@/lib/crypto/token";
import { explainSendError, MAX_MESSAGE_LENGTH, sendDirectText } from "@/lib/meta/send";
import { replyWindow } from "@/lib/messaging-window";
import { GraphError } from "@/lib/meta/graph";
import { markRateLimited, pollAccount, POLL_ACCOUNT_COLUMNS, type PollAccountRow } from "@/lib/meta/poll-account";
import { processPendingEvents } from "@/lib/events/store";
import { runEngine } from "@/lib/engine/run";

export type ActionResult = { ok: boolean; message: string | null };

const isUuid = (v: string) => /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(v);

type ConversationForSend = {
  id: string;
  workspace_id: string;
  last_inbound_at: string | null;
  contacts: { ig_scoped_id: string } | null;
  connected_accounts: { id: string; ig_user_id: string; status: string; rate_limited_until: string | null } | null;
};

/**
 * Resposta manual no Direct.
 * 1. Lê a conversa com a sessão do usuário (RLS garante que é do workspace dele).
 * 2. Bloqueia fora da janela de 24 h.
 * 3. Envia pela Meta com o token decifrado no servidor.
 * 4. Grava a mensagem e coloca a conversa com a equipe (pausa a automação).
 */
export async function sendReply(conversationId: string, _prev: ActionResult, form: FormData): Promise<ActionResult> {
  if (!isUuid(conversationId)) return { ok: false, message: "Conversa inválida." };
  const text = String(form.get("text") ?? "").trim();
  if (!text) return { ok: false, message: "Escreva uma mensagem." };
  if (text.length > MAX_MESSAGE_LENGTH) return { ok: false, message: `Máximo de ${MAX_MESSAGE_LENGTH} caracteres.` };

  const { supabase, user } = await getContext();
  const { data, error } = await supabase
    .from("conversations")
    .select("id, workspace_id, last_inbound_at, contacts(ig_scoped_id), connected_accounts(id, ig_user_id, status, rate_limited_until)")
    .eq("id", conversationId)
    .maybeSingle();
  const conv = data as unknown as ConversationForSend | null;
  if (error || !conv || !conv.contacts || !conv.connected_accounts) return { ok: false, message: "Conversa não encontrada." };

  const window = replyWindow(conv.last_inbound_at);
  if (!window.open) {
    return { ok: false, message: "Fora da janela de 24 horas: a Meta só permite responder depois que o contato escrever de novo." };
  }
  if (conv.connected_accounts.status !== "active") {
    return { ok: false, message: "A conta do Instagram precisa ser reconectada antes de enviar." };
  }

  const paused = conv.connected_accounts.rate_limited_until;
  if (paused && new Date(paused) > new Date()) {
    return { ok: false, message: `A Meta limitou as chamadas da conta. Tente depois das ${hhmm(paused)}.` };
  }

  // Token: só o backend lê (service role), e só da conta desta conversa.
  const admin = createAdminClient();
  const { data: cred } = await admin
    .from("account_credentials")
    .select("token_encrypted")
    .eq("account_id", conv.connected_accounts.id)
    .maybeSingle();
  if (!cred) return { ok: false, message: "Conta sem token cadastrado." };

  let sent;
  try {
    sent = await sendDirectText(conv.connected_accounts.ig_user_id, decryptToken(cred.token_encrypted as string), conv.contacts.ig_scoped_id, text);
  } catch (err) {
    console.error("[caixa] envio falhou:", err instanceof Error ? err.message : err);
    if (err instanceof GraphError && err.isRateLimit) await markRateLimited(admin, conv.connected_accounts.id, err);
    return { ok: false, message: explainSendError(err) };
  }

  const now = new Date().toISOString();
  const { error: insErr } = await supabase.from("messages").insert({
    workspace_id: conv.workspace_id,
    conversation_id: conv.id,
    ig_message_id: sent.messageId,
    direction: "outbound",
    sender_type: "human",
    sent_by: user.id,
    text,
    payload: { via: "chatflow" },
    sent_at: now,
  });
  await supabase
    .from("conversations")
    .update({
      handler: "human",
      automation_paused: true,
      assigned_to: user.id,
      last_message_at: now,
      last_message_preview: text.slice(0, 140),
      unread_count: 0,
    })
    .eq("id", conv.id);

  revalidatePath("/caixa-de-entrada");
  if (insErr) {
    // Enviada pela Meta, mas não registrada: o eco da próxima consulta registra.
    console.error("[caixa] mensagem enviada mas não gravada:", insErr.message);
    return { ok: true, message: "Enviada. O registro aparece na próxima consulta." };
  }
  return { ok: true, message: null };
}

async function updateConversation(conversationId: string, values: Record<string, unknown>): Promise<ActionResult> {
  if (!isUuid(conversationId)) return { ok: false, message: "Conversa inválida." };
  const { supabase } = await getContext();
  const { data, error } = await supabase.from("conversations").update(values).eq("id", conversationId).select("id");
  if (error || !data?.length) return { ok: false, message: "Não foi possível atualizar a conversa." };
  revalidatePath("/caixa-de-entrada");
  return { ok: true, message: null };
}

/** Equipe assume: a automação para de responder nesta conversa. */
export async function takeOver(conversationId: string): Promise<ActionResult> {
  const { user } = await getContext();
  return updateConversation(conversationId, { handler: "human", automation_paused: true, assigned_to: user.id });
}

/** Devolve a conversa para a automação. */
export async function returnToAutomation(conversationId: string): Promise<ActionResult> {
  return updateConversation(conversationId, { handler: "automation", automation_paused: false, assigned_to: null });
}

export async function setAutomationPaused(conversationId: string, paused: boolean): Promise<ActionResult> {
  return updateConversation(conversationId, { automation_paused: paused });
}

/** Transfere para outro membro do workspace (ou remove o responsável). */
export async function assignTo(conversationId: string, userId: string | null): Promise<ActionResult> {
  if (userId !== null && !isUuid(userId)) return { ok: false, message: "Responsável inválido." };
  const { supabase, workspace } = await getContext();
  if (userId) {
    const { data: member } = await supabase
      .from("workspace_members")
      .select("user_id")
      .eq("workspace_id", workspace.id)
      .eq("user_id", userId)
      .maybeSingle();
    if (!member) return { ok: false, message: "Essa pessoa não faz parte da equipe." };
  }
  return updateConversation(conversationId, userId ? { assigned_to: userId, handler: "human" } : { assigned_to: null });
}

const hhmm = (iso: string) =>
  new Intl.DateTimeFormat("pt-BR", { hour: "2-digit", minute: "2-digit", timeZone: APP_TIMEZONE }).format(new Date(iso));

/** Intervalo mínimo entre buscas manuais (cada busca gasta cota da Meta). */
const MANUAL_POLL_MIN_MS = 60_000;

/**
 * "Buscar Direct agora": a consulta automática fica desligada para não esgotar a
 * cota da Meta. Gasta 1 chamada (lista) + 1 por conversa que mudou. Depois
 * processa os eventos e roda o motor, como a consulta automática fazia.
 */
export async function fetchDirectNow(): Promise<ActionResult> {
  const { workspace } = await getContext();
  const admin = createAdminClient();
  const { data, error } = await admin
    .from("connected_accounts")
    .select(POLL_ACCOUNT_COLUMNS)
    .eq("workspace_id", workspace.id)
    .eq("status", "active");
  if (error) return { ok: false, message: "Não foi possível ler as contas." };
  const accounts = (data ?? []) as unknown as PollAccountRow[];
  if (!accounts.length) return { ok: false, message: "Nenhuma conta ativa. Conecte em Conexão Instagram." };

  const now = new Date();
  const parts: string[] = [];
  let ok = true;
  for (const acc of accounts) {
    if (acc.last_polled_at && now.getTime() - new Date(acc.last_polled_at).getTime() < MANUAL_POLL_MIN_MS) {
      parts.push(`@${acc.username ?? acc.ig_user_id}: buscado há menos de 1 min.`);
      continue;
    }
    const r = await pollAccount(admin, acc, now);
    if ("stored" in r) parts.push(`@${r.account}: ${r.stored} mensagem(ns) nova(s).`);
    else if ("skipped" in r) {
      ok = false;
      parts.push(acc.rate_limited_until ? `@${r.account}: a Meta limitou as chamadas; tente depois das ${hhmm(acc.rate_limited_until)}.` : `@${r.account}: ${r.skipped}.`);
    } else {
      ok = false;
      parts.push(
        r.rateLimitedUntil
          ? `@${r.account}: a Meta limitou as chamadas; tente depois das ${hhmm(r.rateLimitedUntil)}.`
          : `@${r.account}: falhou (${r.error}).`,
      );
    }
  }
  try {
    await processPendingEvents(admin, 500);
    await runEngine();
  } catch (err) {
    console.error("[caixa] processamento após busca:", err instanceof Error ? err.message : err);
  }
  revalidatePath("/caixa-de-entrada");
  return { ok, message: parts.join(" ") };
}
