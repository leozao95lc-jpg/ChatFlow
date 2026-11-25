/**
 * Preenche no .env.local as chaves geradas localmente, sem sobrescrever as existentes:
 *   TOKEN_ENCRYPTION_KEY  — criptografa os tokens da Meta no banco
 *   CRON_SECRET           — protege a rota de consulta periódica
 * Uso: npm run chaves
 */
import { randomBytes } from "node:crypto";
import { existsSync, readFileSync, writeFileSync } from "node:fs";

const FILE = ".env.local";
if (!existsSync(FILE)) {
  console.error("Arquivo .env.local não encontrado. Rode antes: Copy-Item .env.example .env.local");
  process.exit(1);
}

const generators: Record<string, () => string> = {
  TOKEN_ENCRYPTION_KEY: () => randomBytes(32).toString("base64"),
  CRON_SECRET: () => randomBytes(32).toString("hex"),
};

let text = readFileSync(FILE, "utf8").replace(/^﻿/, "");
for (const [name, gen] of Object.entries(generators)) {
  const re = new RegExp(`^${name}=(.*)$`, "m");
  const match = text.match(re);
  if (match && match[1].trim()) {
    console.log(`${name}: já preenchida, mantida.`);
    continue;
  }
  const line = `${name}=${gen()}`;
  text = match ? text.replace(re, line) : `${text.trimEnd()}\n${line}\n`;
  console.log(`${name}: gerada.`);
}
writeFileSync(FILE, text, "utf8");
console.log("\nPronto. Guarde uma cópia da TOKEN_ENCRYPTION_KEY: sem ela, os tokens salvos no banco não podem ser lidos.");
