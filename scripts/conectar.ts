/**
 * Cadastra no banco a conta do Instagram do token do painel da Meta, com o token
 * criptografado. Alternativa de linha de comando: o caminho normal é Conexão Instagram →
 * "Conectar conta" no próprio ChatFlow (cola o token do painel da Meta).
 *
 * Uso: npm run conectar -- seu@email.com
 *   (o e-mail é o do usuário do ChatFlow; a conta vai para o workspace em que ele é owner)
 *
 * Lê do .env.local: NEXT_PUBLIC_SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY,
 * TOKEN_ENCRYPTION_KEY, INSTAGRAM_ACCESS_TOKEN e (opcional) INSTAGRAM_ACCOUNT_ID.
 */
import { createClient } from "@supabase/supabase-js";
import { encryptToken, parseKey } from "../src/lib/crypto/token";
import { graphGet } from "../src/lib/meta/graph";

function need(name: string): string {
  const v = process.env[name];
  if (!v) {
    console.error(`Falta ${name} no .env.local.`);
    process.exit(1);
  }
  return v;
}

async function main() {
  const email = process.argv[2]?.trim().toLowerCase();
  if (!email) {
    console.error("Uso: npm run conectar -- seu@email.com");
    process.exit(1);
  }
  const url = need("NEXT_PUBLIC_SUPABASE_URL");
  const serviceKey = need("SUPABASE_SERVICE_ROLE_KEY");
  const token = need("INSTAGRAM_ACCESS_TOKEN");
  const key = parseKey(need("TOKEN_ENCRYPTION_KEY"));

  // 1. Descobre a conta do Instagram do token
  let igId = process.env.INSTAGRAM_ACCOUNT_ID;
  if (!igId) {
    const r = await graphGet<{ data?: { id: string }[] }>("/me/assigned_instagram_accounts", token, { fields: "id" });
    if (!r.data?.length) throw new Error("O token não tem nenhuma conta do Instagram atribuída.");
    if (r.data.length > 1) throw new Error("O token tem mais de uma conta. Defina INSTAGRAM_ACCOUNT_ID no .env.local.");
    igId = r.data[0].id;
  }
  const account = await graphGet<{ id: string; username?: string }>(`/${igId}`, token, { fields: "id,username" });
  console.log(`Conta do token: @${account.username ?? "?"} (${account.id})`);

  // 2. Acha o workspace do usuário
  const db = createClient(url, serviceKey, { auth: { persistSession: false } });
  const { data: profile, error: pErr } = await db.from("profiles").select("id").ilike("email", email).maybeSingle();
  if (pErr) throw new Error(pErr.message);
  if (!profile) throw new Error(`Nenhum usuário com o e-mail ${email}. Crie o usuário no Supabase e entre uma vez no app.`);
  const { data: member } = await db
    .from("workspace_members")
    .select("workspace_id")
    .eq("user_id", profile.id)
    .eq("role", "owner")
    .order("created_at")
    .limit(1)
    .maybeSingle();
  if (!member) throw new Error("Esse usuário não é owner de nenhum workspace.");

  // 3. A mesma conta não pode pertencer a dois workspaces
  const { data: existing } = await db
    .from("connected_accounts")
    .select("id, workspace_id")
    .eq("ig_user_id", account.id)
    .maybeSingle();
  if (existing && existing.workspace_id !== member.workspace_id) {
    throw new Error("Esta conta do Instagram já está conectada a outro workspace.");
  }

  // 4. Grava conta e token criptografado
  const { data: saved, error: aErr } = await db
    .from("connected_accounts")
    .upsert(
      { workspace_id: member.workspace_id, ig_user_id: account.id, username: account.username ?? null, status: "active", last_error: null },
      { onConflict: "ig_user_id" },
    )
    .select("id")
    .single();
  if (aErr) throw new Error(aErr.message);

  const { error: cErr } = await db
    .from("account_credentials")
    .upsert({ account_id: saved.id, token_encrypted: encryptToken(token, key), token_expires_at: null });
  if (cErr) throw new Error(cErr.message);

  console.log("Conta conectada e token salvo criptografado.");
  console.log("Agora apague a linha INSTAGRAM_ACCESS_TOKEN do .env.local: o app passa a usar o token do banco.");
}

main().catch((err) => {
  console.error("ERRO:", err instanceof Error ? err.message : err);
  process.exit(1);
});
