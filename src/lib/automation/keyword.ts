import type { KeywordConfig, RouterConfig } from "./types";

/** Normaliza para comparar: minúsculas, sem acento, espaços simples. */
export function normalize(s: string): string {
  return s
    .normalize("NFD")
    .replace(/\p{Diacritic}/gu, "")
    .toLowerCase()
    .replace(/\s+/g, " ")
    .trim();
}

/**
 * Verifica se o texto bate com alguma palavra-chave.
 * "contains" exige a palavra inteira ("quero" casa com "eu quero!" mas não com "querosene").
 */
export function matchKeywords(text: string | null | undefined, cfg: KeywordConfig): boolean {
  if (!text) return false;
  const prep = cfg.stretch ? (s: string) => squeeze(normalize(s)) : normalize;
  const t = prep(text);
  return cfg.keywords
    .map(prep)
    .filter(Boolean)
    .some((k) => {
      if (cfg.match === "exact") return t === k;
      if (cfg.match === "starts_with") return t.startsWith(k);
      const escaped = k.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
      return new RegExp(`(^|[^\\p{L}\\p{N}])${escaped}($|[^\\p{L}\\p{N}])`, "u").test(t);
    });
}

/**
 * Junta letras repetidas ("querooo" → "quero", "siiim" → "sim"). Aplicada dos dois
 * lados (texto e palavra-chave), então "carro" continua casando com "carro".
 */
export const squeeze = (s: string) => s.replace(/(\p{L})\1+/gu, "$1");

/** Índice do primeiro grupo que bate com o texto, ou -1. */
export function matchRoute(text: string | null | undefined, cfg: RouterConfig): number {
  return (cfg.routes ?? []).findIndex((r) => matchKeywords(text, { keywords: r.keywords, match: cfg.match }));
}
