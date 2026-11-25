import { createCipheriv, createDecipheriv, randomBytes } from "node:crypto";

/**
 * Criptografia dos tokens da Meta antes de irem para o banco.
 * AES-256-GCM (confidencialidade + integridade). Formato: v1:<iv>:<tag>:<cifra>, em base64url.
 * A chave (32 bytes em base64) fica só na variável TOKEN_ENCRYPTION_KEY do servidor:
 * quem tiver acesso apenas ao banco não consegue usar os tokens.
 */

const VERSION = "v1";

export function parseKey(raw: string | undefined): Buffer {
  if (!raw) throw new Error("TOKEN_ENCRYPTION_KEY não configurada");
  const key = Buffer.from(raw, "base64");
  if (key.length !== 32) throw new Error("TOKEN_ENCRYPTION_KEY deve ter 32 bytes em base64");
  return key;
}

const getKey = () => parseKey(process.env.TOKEN_ENCRYPTION_KEY);

export function encryptToken(plain: string, key: Buffer = getKey()): string {
  if (!plain) throw new Error("Token vazio");
  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", key, iv);
  const enc = Buffer.concat([cipher.update(plain, "utf8"), cipher.final()]);
  const tag = cipher.getAuthTag();
  return [VERSION, iv.toString("base64url"), tag.toString("base64url"), enc.toString("base64url")].join(":");
}

export function decryptToken(payload: string, key: Buffer = getKey()): string {
  const [version, iv, tag, data] = payload.split(":");
  if (version !== VERSION || !iv || !tag || !data) throw new Error("Formato de token criptografado inválido");
  const decipher = createDecipheriv("aes-256-gcm", key, Buffer.from(iv, "base64url"));
  decipher.setAuthTag(Buffer.from(tag, "base64url"));
  return Buffer.concat([decipher.update(Buffer.from(data, "base64url")), decipher.final()]).toString("utf8");
}

/** Gera uma chave nova (para o .env.local). */
export const generateKey = () => randomBytes(32).toString("base64");
