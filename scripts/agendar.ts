/**
 * Agenda no Supabase (pg_cron + pg_net) a chamada da consulta do Direct e do motor
 * a cada minuto, no endereço publicado na Vercel. O CRON_SECRET fica no cofre (Vault)
 * do Supabase, não no texto do agendamento.
 *
 * Uso:
 *   npm run agendar -- https://seu-projeto.vercel.app   → cria ou atualiza o agendamento
 *   npm run agendar -- status                          → últimas execuções e respostas
 *   npm run agendar -- parar                           → remove o agendamento
 * Lê SUPABASE_DB_URL e CRON_SECRET do .env.local.
 */
import { Client } from "pg";

const JOB = "chatflow-poll-direct";
const SECRET_NAME = "chatflow_cron_secret";

function fail(msg: string): never {
  console.error(`ERRO: ${msg}`);
  process.exit(1);
}

async function main() {
  const arg = (process.argv[2] ?? "").trim();
  const url = process.env.SUPABASE_DB_URL;
  if (!url) fail("Falta SUPABASE_DB_URL no .env.local.");
  if (!arg) fail("Uso: npm run agendar -- https://seu-projeto.vercel.app   (ou: status | parar)");

  const db = new Client({
    connectionString: url,
    ssl: /127\.0\.0\.1|localhost/.test(url) ? false : { rejectUnauthorized: false },
    connectionTimeoutMillis: 15_000,
  });
  await db.connect().catch((e) => fail(`Não foi possível conectar ao banco: ${e.message}`));

  if (arg === "parar") {
    await db.query("select cron.unschedule(jobid) from cron.job where jobname = $1", [JOB]).catch((e) => fail(e.message));
    console.log("Agendamento removido.");
    return db.end();
  }

  if (arg === "status") {
    const job = await db.query("select schedule, active, command from cron.job where jobname = $1", [JOB]).catch((e) => fail(e.message));
    if (!job.rows.length) {
      console.log("Nenhum agendamento ativo.");
      return db.end();
    }
    const target = /url := '([^']+)'/.exec(job.rows[0].command)?.[1];
    console.log(`Agendado: ${job.rows[0].schedule} (${job.rows[0].active ? "ativo" : "inativo"}) → ${target}`);
    const runs = await db.query(
      `select d.status, d.return_message, d.start_time from cron.job_run_details d join cron.job j on j.jobid = d.jobid
       where j.jobname = $1 order by d.start_time desc limit 5`, [JOB]);
    console.log("\nÚltimas execuções do agendador:");
    for (const r of runs.rows) console.log(`  ${new Date(r.start_time).toISOString()}  ${r.status}  ${r.return_message ?? ""}`);
    const http = await db.query(
      "select status_code, left(coalesce(content, error_msg, ''), 160) as body, created from net._http_response order by created desc limit 5",
    ).catch(() => ({ rows: [] as { status_code: number; body: string; created: string }[] }));
    console.log("\nÚltimas respostas do ChatFlow:");
    for (const r of http.rows) console.log(`  ${new Date(r.created).toISOString()}  HTTP ${r.status_code ?? "-"}  ${r.body}`);
    return db.end();
  }

  // Criar / atualizar
  const base = arg.replace(/\/+$/, "");
  if (!/^https:\/\/[a-z0-9.-]+$/i.test(base)) fail("Informe só o endereço, ex.: https://chatflow-abc.vercel.app");
  const secret = process.env.CRON_SECRET;
  if (!secret || secret.length < 32) fail("CRON_SECRET ausente ou curto no .env.local (rode npm run chaves).");
  const endpoint = `${base}/api/cron/poll-direct`;

  for (const sql of [
    "create extension if not exists pg_cron with schema pg_catalog",
    "create extension if not exists pg_net with schema extensions",
  ]) {
    await db.query(sql).catch((e) => fail(`${e.message}\nAtive pg_cron e pg_net em Database > Extensions no painel do Supabase e rode de novo.`));
  }

  const existing = await db.query("select id from vault.secrets where name = $1", [SECRET_NAME]);
  if (existing.rows.length) await db.query("select vault.update_secret($1, $2)", [existing.rows[0].id, secret]);
  else await db.query("select vault.create_secret($1, $2)", [secret, SECRET_NAME]);

  await db.query("select cron.unschedule(jobid) from cron.job where jobname = $1", [JOB]);
  // O endereço foi validado acima (só https + domínio), então pode ir no texto do comando.
  await db.query(
    `select cron.schedule($1, '* * * * *', $cmd$
       select net.http_post(
         url := '${endpoint}',
         headers := jsonb_build_object(
           'Content-Type', 'application/json',
           'Authorization', 'Bearer ' || (select decrypted_secret from vault.decrypted_secrets where name = '${SECRET_NAME}')),
         body := '{}'::jsonb,
         timeout_milliseconds := 55000)
     $cmd$)`,
    [JOB],
  );
  console.log(`Agendado a cada minuto: ${endpoint}`);
  console.log('Confira em 2 minutos com: npm run agendar -- status   (o esperado é "HTTP 200")');
  await db.end();
}

main().catch((e) => fail(e instanceof Error ? e.message : String(e)));
