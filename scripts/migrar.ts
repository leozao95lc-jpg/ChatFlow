/**
 * Aplica as migrations de supabase/migrations direto no banco, em ordem, cada uma
 * numa transação (tudo ou nada). Registra o que foi aplicado na mesma tabela que a
 * CLI do Supabase usa (supabase_migrations.schema_migrations), então rodar de novo
 * só aplica o que falta.
 *
 * Existe porque o editor SQL do painel recusa trechos válidos do PostgreSQL
 * (ex.: "security definer") antes mesmo de enviá-los ao banco.
 *
 * Uso: npm run migrar
 * Lê SUPABASE_DB_URL do .env.local (Connect > Session pooler, com a senha do banco).
 */
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { Client } from "pg";

const DIR = join(process.cwd(), "supabase", "migrations");

/**
 * Migrations aplicadas antes de este comando existir (pelo editor do painel) não
 * estão registradas. Para as conhecidas, detecta se o objeto principal já existe.
 */
const PROBES: Record<string, string> = {
  "20261119000100": "select to_regclass('public.workspaces') is not null",
  "20261119000200": "select exists (select 1 from pg_proc where proname = 'is_member' and pronamespace = 'public'::regnamespace)",
  "20261119000300": "select exists (select 1 from pg_proc where proname = 'dashboard_metrics' and pronamespace = 'public'::regnamespace)",
};

function fail(msg: string): never {
  console.error(`ERRO: ${msg}`);
  process.exit(1);
}

async function main() {
  const url = process.env.SUPABASE_DB_URL;
  if (!url) fail("Falta SUPABASE_DB_URL no .env.local (roteiro em docs/SETUP-SUPABASE.md, passo 2).");
  if (url.includes("[YOUR-PASSWORD]") || url.includes("[SUA-SENHA]")) {
    fail("Troque [YOUR-PASSWORD] pela senha do banco na SUPABASE_DB_URL.");
  }

  const local = /@(localhost|127\.0\.0\.1)[:/]/.test(url) || url.includes("host=/");
  const db = new Client({
    connectionString: url,
    // O pooler do Supabase exige SSL. O certificado não é validado contra uma CA
    // local (padrão da documentação do Supabase para node-postgres).
    ssl: local ? false : { rejectUnauthorized: false },
    connectionTimeoutMillis: 15_000,
  });

  try {
    await db.connect();
  } catch (err) {
    const m = err instanceof Error ? err.message : String(err);
    if (/password authentication failed/i.test(m)) fail("Senha do banco incorreta na SUPABASE_DB_URL.");
    if (/ENOTFOUND|EAI_AGAIN/i.test(m)) fail("Endereço do banco não encontrado. Use a URI do 'Session pooler'.");
    if (/ENETUNREACH|EHOSTUNREACH/i.test(m)) fail("Sem rota até o banco. Use a URI do 'Session pooler' (a conexão direta exige IPv6).");
    fail(`Não foi possível conectar: ${m}`);
  }

  await db.query(`create schema if not exists supabase_migrations`);
  await db.query(`create table if not exists supabase_migrations.schema_migrations (
    version text primary key, statements text[], name text)`);

  const applied = new Set(
    (await db.query<{ version: string }>("select version from supabase_migrations.schema_migrations")).rows.map((r) => r.version),
  );

  const files = readdirSync(DIR).filter((f) => /^\d+_.+\.sql$/.test(f)).sort();
  if (files.length === 0) fail(`Nenhuma migration encontrada em ${DIR}. Rode o comando na pasta do projeto.`);

  let ran = 0;
  for (const file of files) {
    const version = file.split("_")[0];
    const name = file.slice(version.length + 1, -4);
    if (applied.has(version)) {
      console.log(`  já aplicada  ${file}`);
      continue;
    }

    const probe = PROBES[version];
    if (probe && (await db.query<{ "?column?": boolean }>(probe)).rows[0]["?column?"]) {
      await db.query("insert into supabase_migrations.schema_migrations (version, name) values ($1, $2)", [version, name]);
      console.log(`  já existia   ${file} (aplicada antes pelo painel; registrada agora)`);
      continue;
    }

    const sql = readFileSync(join(DIR, file), "utf8");
    try {
      await db.query("begin");
      await db.query(sql);
      await db.query("insert into supabase_migrations.schema_migrations (version, name) values ($1, $2)", [version, name]);
      await db.query("commit");
      console.log(`  aplicada     ${file}`);
      ran++;
    } catch (err) {
      await db.query("rollback").catch(() => undefined);
      console.error(`\nFalhou em ${file}. Nada desta migration foi aplicado.`);
      fail(err instanceof Error ? err.message : String(err));
    }
  }

  const check = await db.query(`
    select
      (select count(*) from pg_tables where schemaname = 'public')::int as tabelas,
      (select count(*) from pg_tables where schemaname = 'public' and rowsecurity)::int as com_rls,
      (select count(*) from pg_trigger where tgname = 'on_auth_user_created')::int as gatilho_cadastro,
      (select count(*) from pg_proc where proname = 'dashboard_metrics')::int as funcao_dashboard,
      (select count(*) from auth.users u where not exists (
         select 1 from public.workspace_members m where m.user_id = u.id))::int as usuarios_sem_espaco,
      has_table_privilege('authenticated', 'public.workspace_members', 'select') as leitura_logado`);
  const c = check.rows[0];
  console.log(`\n${ran} migration(s) aplicada(s) agora.`);
  console.log(`Conferência: ${c.tabelas} tabelas, ${c.com_rls} com RLS, gatilho de cadastro: ${c.gatilho_cadastro}, função do dashboard: ${c.funcao_dashboard}`);
  console.log(`Usuários sem espaço de trabalho: ${c.usuarios_sem_espaco} | leitura liberada para usuários logados: ${c.leitura_logado ? "sim" : "NÃO"}`);
  const ok =
    c.tabelas === c.com_rls && c.gatilho_cadastro === 1 && c.funcao_dashboard === 1 &&
    c.usuarios_sem_espaco === 0 && c.leitura_logado === true;
  console.log(ok ? "Tudo certo." : "ATENÇÃO: algo não bate. Mande esta saída para análise.");
  await db.end();
  if (!ok) process.exit(1);
}

main().catch((err) => fail(err instanceof Error ? err.message : String(err)));
