"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { getContext } from "@/lib/workspace";
import { isContactStatus } from "@/lib/labels";

export type FormState = { ok: boolean; message: string | null };

const isUuid = (v: string) => /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(v);

export async function updateContact(contactId: string, _prev: FormState, form: FormData): Promise<FormState> {
  if (!isUuid(contactId)) return { ok: false, message: "Contato inválido." };
  const name = String(form.get("name") ?? "").trim();
  const notes = String(form.get("notes") ?? "");
  const status = form.get("status");
  if (name.length > 120) return { ok: false, message: "Nome muito longo (máximo 120)." };
  if (notes.length > 5000) return { ok: false, message: "Observações muito longas (máximo 5.000 caracteres)." };
  if (!isContactStatus(status)) return { ok: false, message: "Status inválido." };

  const { supabase } = await getContext();
  const { data, error } = await supabase
    .from("contacts")
    .update({ name: name || null, notes, status })
    .eq("id", contactId)
    .select("id");
  if (error || !data?.length) return { ok: false, message: "Não foi possível salvar." };
  revalidatePath(`/contatos/${contactId}`);
  revalidatePath("/contatos");
  return { ok: true, message: "Contato salvo." };
}

/** Adiciona etiqueta pelo nome; cria a etiqueta no workspace se ainda não existir. */
export async function addTag(contactId: string, _prev: FormState, form: FormData): Promise<FormState> {
  if (!isUuid(contactId)) return { ok: false, message: "Contato inválido." };
  const name = String(form.get("tag") ?? "").trim().toLowerCase();
  if (!name || name.length > 40) return { ok: false, message: "Etiqueta entre 1 e 40 caracteres." };

  const { supabase, workspace } = await getContext();
  const { data: contact } = await supabase.from("contacts").select("id").eq("id", contactId).maybeSingle();
  if (!contact) return { ok: false, message: "Contato não encontrado." };

  let { data: tag } = await supabase.from("tags").select("id").eq("workspace_id", workspace.id).eq("name", name).maybeSingle();
  if (!tag) {
    const created = await supabase.from("tags").insert({ workspace_id: workspace.id, name }).select("id").single();
    if (created.error) {
      // Criada em paralelo por outra pessoa: busca de novo.
      ({ data: tag } = await supabase.from("tags").select("id").eq("workspace_id", workspace.id).eq("name", name).maybeSingle());
    } else {
      tag = created.data;
    }
  }
  if (!tag) return { ok: false, message: "Não foi possível criar a etiqueta." };

  const { error } = await supabase
    .from("contact_tags")
    .upsert({ contact_id: contactId, tag_id: tag.id, workspace_id: workspace.id }, { onConflict: "contact_id,tag_id", ignoreDuplicates: true });
  if (error) return { ok: false, message: "Não foi possível adicionar a etiqueta." };
  revalidatePath(`/contatos/${contactId}`);
  revalidatePath("/contatos");
  return { ok: true, message: null };
}

export async function removeTag(contactId: string, tagId: string): Promise<FormState> {
  if (!isUuid(contactId) || !isUuid(tagId)) return { ok: false, message: "Dados inválidos." };
  const { supabase } = await getContext();
  const { error } = await supabase.from("contact_tags").delete().eq("contact_id", contactId).eq("tag_id", tagId);
  if (error) return { ok: false, message: "Não foi possível remover a etiqueta." };
  revalidatePath(`/contatos/${contactId}`);
  revalidatePath("/contatos");
  return { ok: true, message: null };
}

/**
 * Exclusão definitiva dos dados de um contato (LGPD / RGPD): ficha, etiquetas,
 * conversas, mensagens, execuções e eventos brutos. O banco confere o papel
 * (proprietário ou administrador) e registra a exclusão sem dados pessoais.
 * Se a pessoa voltar a interagir, entra como contato novo.
 */
export async function deleteContactData(contactId: string, confirmation: string): Promise<FormState> {
  if (!isUuid(contactId)) return { ok: false, message: "Contato inválido." };
  if (confirmation.trim().toUpperCase() !== "EXCLUIR") return { ok: false, message: 'Digite EXCLUIR para confirmar.' };

  const { supabase, canAdmin } = await getContext();
  if (!canAdmin) return { ok: false, message: "Somente proprietário ou administrador pode excluir dados." };

  const { error } = await supabase.rpc("delete_contact_data", { p_contact: contactId });
  if (error) {
    console.error("[contatos] exclusão falhou:", error.code, error.message);
    return { ok: false, message: error.code === "42501" ? "Sem permissão para excluir." : "Não foi possível excluir. Tente de novo." };
  }
  revalidatePath("/contatos");
  revalidatePath("/caixa-de-entrada");
  redirect("/contatos?excluido=1");
}
