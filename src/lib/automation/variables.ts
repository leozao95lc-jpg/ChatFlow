/**
 * Variáveis nos textos das automações.
 * {usuario} → @nome_de_usuario do contato (vazio se a Meta não informou o nome).
 */
export const VARIABLES = [{ token: "{usuario}", description: "@ do contato" }] as const;

const KNOWN = new Set(VARIABLES.map((v) => v.token.slice(1, -1)));
const TOKEN_RE = /\{([a-zA-Z_à-ú]+)\}/g;

/** Maior tamanho possível de um @usuario do Instagram (30) + "@". */
export const USERNAME_MAX = 31;

export function renderText(text: string, vars: { username: string | null }): string {
  const out = text.replace(/\{usuario\}/gi, vars.username ? `@${vars.username.replace(/^@/, "")}` : "");
  if (vars.username) return out;
  // Sem nome: tira sobras como "Oi , ..." ou espaços duplos.
  return out
    .replace(/[ \t]{2,}/g, " ")
    .replace(/ +([,.!?;:])/g, "$1")
    .replace(/,([!?.])/g, "$1")
    .replace(/^[ \t]*[,;:][ \t]*/gm, "")
    .trim();
}

/** Variáveis escritas que o ChatFlow não conhece (ex.: {nome}). */
export function unknownVariables(text: string): string[] {
  const found = new Set<string>();
  for (const m of text.matchAll(TOKEN_RE)) if (!KNOWN.has(m[1].toLowerCase())) found.add(`{${m[1]}}`);
  return [...found];
}

export const countVariables = (text: string) => (text.match(/\{usuario\}/gi) ?? []).length;
