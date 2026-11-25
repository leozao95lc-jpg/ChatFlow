// Copia as variáveis necessárias do .env.local para o projeto na Vercel (ambiente de produção).
// Uso: npm run vercel:env   (depois de "npx vercel login" e "npx vercel link")
// Só envia o que o app usa em produção. Ficam de fora: SUPABASE_DB_URL (só migrations)
// e INSTAGRAM_ACCESS_TOKEN (provisório, já está criptografado no banco).
import { readFileSync } from "node:fs";
import { spawnSync } from "node:child_process";

const KEYS = [
  "NEXT_PUBLIC_SUPABASE_URL",
  "NEXT_PUBLIC_SUPABASE_ANON_KEY",
  "SUPABASE_SERVICE_ROLE_KEY",
  "TOKEN_ENCRYPTION_KEY",
  "CRON_SECRET",
  "INSTAGRAM_APP_ID",
  "INSTAGRAM_APP_SECRET",
  "META_WEBHOOK_VERIFY_TOKEN",
  "NEXT_PUBLIC_APP_TIMEZONE",
];
const REQUIRED = KEYS.filter((k) => k !== "INSTAGRAM_APP_ID" && k !== "NEXT_PUBLIC_APP_TIMEZONE");

const env = Object.fromEntries(
  readFileSync(".env.local", "utf8")
    .replace(/^﻿/, "")
    .split(/\r?\n/)
    .filter((l) => /^[A-Z0-9_]+=/.test(l))
    .map((l) => [l.slice(0, l.indexOf("=")), l.slice(l.indexOf("=") + 1).trim()]),
);

const missing = REQUIRED.filter((k) => !env[k]);
if (missing.length) {
  console.error(`Faltam no .env.local: ${missing.join(", ")}`);
  process.exit(1);
}

const win = process.platform === "win32";
const vercel = (args, input) =>
  spawnSync(win ? "npx.cmd" : "npx", ["vercel", ...args], { input, encoding: "utf8", shell: win, stdio: [input == null ? "inherit" : "pipe", "pipe", "pipe"] });

let ok = 0;
for (const key of KEYS) {
  const value = env[key];
  if (!value) {
    console.log(`  pulada      ${key} (vazia)`);
    continue;
  }
  vercel(["env", "rm", key, "production", "-y"]); // troca o valor, se já existir
  const r = vercel(["env", "add", key, "production"], value);
  if (r.status === 0) {
    ok++;
    console.log(`  enviada     ${key}`);
  } else {
    console.error(`  ERRO        ${key}: ${(r.stderr || r.stdout || "").trim().split("\n").pop()}`);
  }
}
console.log(`\n${ok} variável(is) enviada(s). Agora publique: npx vercel --prod`);
