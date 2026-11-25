import { randomBytes } from "node:crypto";

/**
 * Links rastreados: o botão aponta para <base>/l/<codigo>; o ChatFlow conta o
 * clique e redireciona. Sem endereço público https (ex.: rodando em localhost),
 * não rastreia: manda o link original, para nunca entregar um link quebrado.
 */
export function trackingBaseUrl(env: NodeJS.ProcessEnv = process.env): string | null {
  // Na Vercel, o domínio de produção vem pronto (não depende do .env.local).
  if (env.VERCEL && env.VERCEL_PROJECT_PRODUCTION_URL) return `https://${env.VERCEL_PROJECT_PRODUCTION_URL}`;
  const configured = env.NEXT_PUBLIC_APP_URL?.trim().replace(/\/+$/, "");
  if (configured && /^https:\/\/[^/]+\.[^/]+/.test(configured) && !/localhost|127\.0\.0\.1/.test(configured)) return configured;
  return null;
}

const ALPHABET = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789";

/** Código de 10 caracteres (62^10 ≈ 8 × 10^17: impossível de adivinhar na prática). */
export function newLinkCode(): string {
  const bytes = randomBytes(10);
  return Array.from(bytes, (b) => ALPHABET[b % ALPHABET.length]).join("");
}

export const isLinkCode = (v: string) => /^[A-Za-z0-9]{10}$/.test(v);

/**
 * Robôs que abrem o link sozinhos (prévia do Instagram/Facebook/WhatsApp,
 * buscadores). Sem esse filtro, quase todo envio apareceria como "clicado".
 */
const BOT_UA = /facebookexternalhit|facebot|meta-externalagent|meta-externalfetcher|instagram.*bot|whatsapp|telegrambot|twitterbot|slackbot|discordbot|linkedinbot|googlebot|bingbot|applebot|bot\b|crawler|spider|preview|curl|wget|python-requests|headless/i;

export const isBotUserAgent = (ua: string | null | undefined) => !ua || BOT_UA.test(ua);
