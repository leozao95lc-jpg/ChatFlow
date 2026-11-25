/** Aceita só caminhos internos, para o parâmetro "next" não virar redirecionamento aberto. */
export function safeNext(value: unknown): string {
  const v = typeof value === "string" ? value : "";
  if (!v.startsWith("/") || v.startsWith("//") || v.startsWith("/\\") || /[\r\n]/.test(v)) return "/dashboard";
  return v;
}
