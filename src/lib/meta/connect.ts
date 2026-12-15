import type { SupabaseClient } from "@supabase/supabase-js";
import { encryptToken } from "@/lib/crypto/token";
import { GraphError, graphGet, graphPost } from "@/lib/meta/graph";

export type IgChoice = { id: string; username: string | null };

export type ConnectResult =
  | { kind: "connected"; username: string | null; webhookSubscribed: boolean; reconnected: boolean }
  | { kind: "choose"; accounts: IgChoice[] }
  | { kind: "error"; message: string };

/** Mensagem clara para os erros mais comuns da Meta ao validar o token. */
function explain(err: unknown): string {
  if (err instanceof GraphError) {
    if (err.isAuthError) return "A Meta recusou o token (inválido, expirado ou sem permissão). Gere um novo no painel do app e cole de novo.";
    if (err.isRateLimit) return `A Meta limitou as chamadas agora. Tente de novo em ${err.retryAfterMinutes} min.`;
    return `A Meta respondeu: ${err.message}`;
  }
  return "Não foi possível falar com a Meta. Tente de novo.";
}

/**
 * Conecta (ou reconecta) uma conta do Instagram a partir do token gerado no
 * painel do app da Meta (token de usuário do sistema, não expira).
 * - Descobre as contas do token; com mais de uma, pede para escolher.
 * - Grava conta + token criptografado; zera erro, pausa e cursor da consulta.
 * - Inscreve a conta nos webhooks (comentários e mensagens).
 * Custa 3 chamadas à Meta.
 */
export async function connectInstagram(
  db: SupabaseClient,
  workspaceId: string,
  rawToken: string,
  chosenIgId?: string,
  fetchImpl?: typeof fetch,
  /** Limite de contas ativas do plano. Não vale para reconectar uma conta já ativa. */
  accountLimit?: { max: number; message: string },
): Promise<ConnectResult> {
  const token = rawToken.trim().replace(/\s+/g, "");
  if (token.length < 50 || !/^[A-Za-z0-9_-]+$/.test(token)) {
    return { kind: "error", message: "Isso não parece um token da Meta. Copie o token inteiro gerado no painel do app." };
  }

  let accounts: IgChoice[];
  try {
    const r = await graphGet<{ data?: { id: string; username?: string }[] }>(
      "/me/assigned_instagram_accounts",
      token,
      { fields: "id,username" },
      fetchImpl,
    );
    accounts = (r.data ?? []).map((a) => ({ id: a.id, username: a.username ?? null }));
  } catch (err) {
    return { kind: "error", message: explain(err) };
  }
  if (!accounts.length) {
    return { kind: "error", message: "O token não tem nenhuma conta do Instagram atribuída. No painel da Meta, adicione a conta antes de gerar o token." };
  }

  let account: IgChoice | undefined;
  if (chosenIgId) {
    account = accounts.find((a) => a.id === chosenIgId);
    if (!account) return { kind: "error", message: "Essa conta não pertence ao token informado." };
  } else if (accounts.length > 1) {
    return { kind: "choose", accounts };
  } else {
    account = accounts[0];
  }

  const { data: existing, error: exErr } = await db
    .from("connected_accounts")
    .select("id, workspace_id, status")
    .eq("ig_user_id", account.id)
    .maybeSingle();
  if (exErr) return { kind: "error", message: "Não foi possível ler as contas conectadas." };
  if (existing && existing.workspace_id !== workspaceId) {
    return { kind: "error", message: "Esta conta do Instagram já está conectada a outro espaço de trabalho." };
  }

  const alreadyActive = !!existing && existing.status === "active";
  if (accountLimit && !alreadyActive) {
    const { count, error: cntErr } = await db
      .from("connected_accounts")
      .select("id", { count: "exact", head: true })
      .eq("workspace_id", workspaceId)
      .eq("status", "active");
    if (cntErr) return { kind: "error", message: "Não foi possível conferir o limite do plano." };
    if ((count ?? 0) >= accountLimit.max) return { kind: "error", message: accountLimit.message };
  }

  const { data: saved, error: aErr } = await db
    .from("connected_accounts")
    .upsert(
      {
        workspace_id: workspaceId,
        ig_user_id: account.id,
        username: account.username,
        status: "active",
        last_error: null,
        rate_limited_until: null,
        rate_limit_streak: 0,
        poll_cursor: {},
      },
      { onConflict: "ig_user_id" },
    )
    .select("id")
    .single();
  if (aErr || !saved) return { kind: "error", message: "Não foi possível salvar a conta." };

  const { error: cErr } = await db
    .from("account_credentials")
    .upsert({ account_id: saved.id, token_encrypted: encryptToken(token), token_expires_at: null });
  if (cErr) return { kind: "error", message: "Conta salva, mas o token não foi gravado. Tente de novo." };

  // Comentários chegam por webhook: a conta precisa estar inscrita no app.
  let webhookSubscribed = true;
  try {
    await graphPost(`/${account.id}/subscribed_apps`, token, { subscribed_fields: "comments,messages" }, fetchImpl);
  } catch (err) {
    webhookSubscribed = false;
    console.error("[conexao] inscrição nos webhooks falhou:", err instanceof Error ? err.message : err);
  }

  return { kind: "connected", username: account.username, webhookSubscribed, reconnected: !!existing };
}
