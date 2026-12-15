"use server";

import { revalidatePath } from "next/cache";
import { getContext } from "@/lib/workspace";
import { createAdminClient } from "@/lib/supabase/admin";
import { connectInstagram } from "@/lib/meta/connect";
import { limitMessage } from "@/lib/plans";

export type DisconnectResult = { ok: boolean; message: string | null };

const isUuid = (v: string) => /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(v);

/** Apaga o token da conta e marca como revogada. Reconectar: Conexão Instagram → Conectar conta. */
export async function disconnectAccount(accountId: string): Promise<DisconnectResult> {
  if (!isUuid(accountId)) return { ok: false, message: "Conta inválida." };
  const { supabase, canAdmin } = await getContext();
  if (!canAdmin) return { ok: false, message: "Somente proprietário ou administrador pode desconectar." };
  const { error } = await supabase.rpc("disconnect_account", { p_account: accountId });
  if (error) {
    console.error("[conexao] desconectar falhou:", error.code, error.message);
    return { ok: false, message: "Não foi possível desconectar." };
  }
  revalidatePath("/conexao-instagram");
  revalidatePath("/saude");
  return { ok: true, message: null };
}

export type ConnectState =
  | { status: "idle" }
  | { status: "choose"; accounts: { id: string; username: string | null }[] }
  | { status: "done"; message: string; warning?: string }
  | { status: "error"; message: string };

/**
 * Conectar pela tela: recebe o token do painel da Meta, valida, guarda
 * criptografado e inscreve a conta nos webhooks. O token nunca volta ao navegador.
 */
export async function connectAccountAction(token: string, igId?: string): Promise<ConnectState> {
  const { workspace, canAdmin, plan } = await getContext();
  if (!canAdmin) return { status: "error", message: "Somente proprietário ou administrador pode conectar contas." };
  if (igId !== undefined && !/^\d{5,30}$/.test(igId)) return { status: "error", message: "Conta inválida." };

  const r = await connectInstagram(createAdminClient(), workspace.id, token, igId, undefined, {
    max: plan.limits.contas,
    message: limitMessage(plan, "contas"),
  });
  if (r.kind === "error") return { status: "error", message: r.message };
  if (r.kind === "choose") return { status: "choose", accounts: r.accounts };

  revalidatePath("/conexao-instagram");
  revalidatePath("/saude");
  return {
    status: "done",
    message: `@${r.username ?? "conta"} ${r.reconnected ? "reconectada: token atualizado" : "conectada"}.`,
    warning: r.webhookSubscribed
      ? undefined
      : "Não consegui inscrever a conta para receber comentários. No painel do app da Meta, confira a inscrição em Webhooks (campos comments e messages).",
  };
}
