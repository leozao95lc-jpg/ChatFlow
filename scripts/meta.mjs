// Utilitário do teste de viabilidade da Meta. Uso (PowerShell):
//   npm run meta -- conta          → mostra a conta do token
//   npm run meta -- inscrever      → inscreve a conta nos webhooks (comments, messages)
//   npm run meta -- inscricao      → mostra em quais campos a conta está inscrita
//   npm run meta -- comentarios    → lê comentários recentes direto pela API (sem webhook)
//   npm run meta -- conversas      → lê as conversas recentes do Direct direto pela API (sem webhook)
//   npm run meta -- responder <id_do_comentario> "texto"   → envia UMA resposta privada (mensagem real!)
//   npm run meta -- simular [id]   → envia um evento assinado de teste para o servidor local
//   npm run meta -- consultar      → dispara agora a consulta periódica do Direct (servidor local)
//
// Configuração da Meta: "API setup with Unified login" (graph.facebook.com, token de usuário do sistema).
// Lê INSTAGRAM_ACCESS_TOKEN, INSTAGRAM_APP_SECRET e (opcional) INSTAGRAM_ACCOUNT_ID do .env.local.
import { createHmac } from "node:crypto";

const API = `https://${process.env.META_GRAPH_HOST || "graph.facebook.com"}/v25.0`;
const token = process.env.INSTAGRAM_ACCESS_TOKEN;
const [cmd, ...args] = process.argv.slice(2);

function needToken() {
  if (!token) {
    console.error("Falta INSTAGRAM_ACCESS_TOKEN no .env.local (gere no painel da Meta — ver docs/TESTE-WEBHOOK-META.md).");
    process.exit(1);
  }
}

async function call(path, { method = "GET", params = {}, body } = {}) {
  const url = new URL(`${API}${path}`);
  for (const [k, v] of Object.entries(params)) url.searchParams.set(k, v);
  const res = await fetch(url, {
    method,
    headers: { authorization: `Bearer ${token}`, ...(body ? { "content-type": "application/json" } : {}) },
    body: body ? JSON.stringify(body) : undefined,
  });
  const json = await res.json().catch(() => ({}));
  if (!res.ok) {
    const e = json.error ?? {};
    console.error(`ERRO ${res.status}: ${e.message ?? "sem mensagem"} (código ${e.code ?? "?"}, subcódigo ${e.error_subcode ?? "-"})`);
    process.exit(1);
  }
  return json;
}

/** ID da conta do Instagram: do .env.local ou da lista de contas atribuídas ao token. */
async function accountId() {
  if (process.env.INSTAGRAM_ACCOUNT_ID) return process.env.INSTAGRAM_ACCOUNT_ID;
  const r = await call("/me/assigned_instagram_accounts", { params: { fields: "id,username" } });
  const list = r.data ?? [];
  if (!list.length) {
    console.error("O token não tem nenhuma conta do Instagram atribuída. Resposta da Meta:", JSON.stringify(r));
    process.exit(1);
  }
  if (list.length > 1) console.log("Mais de uma conta atribuída; usando a primeira. Defina INSTAGRAM_ACCOUNT_ID para escolher:", list);
  return list[0].id ?? list[0].instagram_account_id;
}

switch (cmd) {
  case "conta": {
    needToken();
    const id = await accountId();
    console.log(await call(`/${id}`, { params: { fields: "id,username" } }));
    break;
  }
  case "inscrever": {
    needToken();
    console.log(await call(`/${await accountId()}/subscribed_apps`, { method: "POST", params: { subscribed_fields: "comments,messages" } }));
    break;
  }
  case "inscricao": {
    needToken();
    console.log(JSON.stringify(await call(`/${await accountId()}/subscribed_apps`), null, 2));
    break;
  }
  case "comentarios": {
    needToken();
    const media = await call(`/${await accountId()}/media`, { params: { fields: "id,caption,media_product_type,timestamp,comments_count", limit: "5" } });
    for (const m of media.data ?? []) {
      console.log(`\n[${m.media_product_type}] ${m.id} — ${m.comments_count} comentário(s) — ${(m.caption ?? "").slice(0, 50)}`);
      if (!m.comments_count) continue;
      const c = await call(`/${m.id}/comments`, { params: { fields: "id,text,username,timestamp", limit: "10" } });
      for (const x of c.data ?? []) console.log(`   ${x.id}  @${x.username ?? "?"}: ${x.text}`);
      if (!(c.data ?? []).length) console.log("   (a API não devolveu comentários — possível restrição de acesso)");
    }
    break;
  }
  case "token": {
    needToken();
    // Mostra as permissões do token (não imprime o token).
    const appId = process.env.INSTAGRAM_APP_ID;
    const secret = process.env.INSTAGRAM_APP_SECRET;
    if (!appId || !secret) {
      console.error("Preencha INSTAGRAM_APP_ID (o ID do app que aparece no topo do painel da Meta) no .env.local.");
      process.exit(1);
    }
    // debug_token exige o token do app (ID|segredo), enviado só para a Meta.
    const url = new URL(`${API}/debug_token`);
    url.searchParams.set("input_token", token);
    url.searchParams.set("access_token", `${appId}|${secret}`);
    const res = await fetch(url);
    const r = await res.json();
    if (!res.ok) {
      console.error(`ERRO ${res.status}: ${r.error?.message ?? "sem mensagem"} (código ${r.error?.code ?? "?"})`);
      process.exit(1);
    }
    const d = r.data ?? {};
    console.log("Válido:", d.is_valid, "| Tipo:", d.type, "| Expira:", d.expires_at ? new Date(d.expires_at * 1000).toISOString() : "nunca");
    console.log("Permissões:", (d.scopes ?? []).join(", ") || "(nenhuma)");
    for (const g of d.granular_scopes ?? []) console.log(`   ${g.scope}: ${(g.target_ids ?? ["todas"]).join(", ")}`);
    break;
  }
  case "conversas": {
    needToken();
    const id = await accountId();
    const r = await call(`/${id}/conversations`, {
      params: { platform: "instagram", fields: "updated_time,messages.limit(3){message,from,created_time}", limit: "5" },
    });
    const list = r.data ?? [];
    if (!list.length) console.log("Nenhuma conversa devolvida pela API.");
    for (const c of list) {
      console.log(`\nConversa ${c.id} — atualizada em ${c.updated_time}`);
      for (const m of c.messages?.data ?? []) {
        console.log(`   ${m.created_time}  @${m.from?.username ?? m.from?.id ?? "?"}: ${m.message ?? "(sem texto)"}`);
      }
    }
    break;
  }
  case "responder": {
    needToken();
    const [commentId, text] = args;
    if (!commentId || !text) {
      console.error('Uso: npm run meta -- responder <id_do_comentario> "texto"');
      process.exit(1);
    }
    console.log(await call(`/${await accountId()}/messages`, { method: "POST", body: { recipient: { comment_id: commentId }, message: { text } } }));
    break;
  }
  case "simular": {
    const secret = process.env.INSTAGRAM_APP_SECRET;
    if (!secret) {
      console.error("Falta INSTAGRAM_APP_SECRET no .env.local.");
      process.exit(1);
    }
    const body = JSON.stringify({
      object: "instagram",
      entry: [{ id: args[0] ?? process.env.INSTAGRAM_ACCOUNT_ID ?? "0", time: Math.floor(Date.now() / 1000), changes: [{ field: "comments", value: { from: { id: "1", username: "simulado.local" }, id: `sim-${Date.now()}`, text: "EVENTO SIMULADO (não veio da Meta)" } }] }],
    });
    const sig = `sha256=${createHmac("sha256", secret).update(body).digest("hex")}`;
    const res = await fetch("http://localhost:3000/api/webhooks/meta", { method: "POST", body, headers: { "x-hub-signature-256": sig } });
    console.log(res.status, await res.text());
    if (!args[0] && !process.env.INSTAGRAM_ACCOUNT_ID) console.log("Dica: informe o ID da conta (npm run meta simular <id>) para o evento aparecer na tela.");
    break;
  }
  case "consultar": {
    // Dispara agora a consulta periódica do Direct no servidor local.
    const secret = process.env.CRON_SECRET;
    if (!secret) {
      console.error("Falta CRON_SECRET no .env.local (rode npm run chaves).");
      process.exit(1);
    }
    const res = await fetch("http://localhost:3000/api/cron/poll-direct", { method: "POST", headers: { authorization: `Bearer ${secret}` } });
    console.log(res.status, JSON.stringify(await res.json().catch(() => ({})), null, 2));
    break;
  }
  default:
    console.log("Comandos: conta | token | inscrever | inscricao | comentarios | conversas | responder <id> \"texto\" | simular [id] | consultar");
}
