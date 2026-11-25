/** Leitura centralizada das variáveis de ambiente. */

export const publicEnv = {
  supabaseUrl: process.env.NEXT_PUBLIC_SUPABASE_URL ?? "",
  supabaseAnonKey: process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY ?? "",
};

export const isSupabaseConfigured = () => Boolean(publicEnv.supabaseUrl && publicEnv.supabaseAnonKey);

/**
 * Fuso para exibir datas e agrupar indicadores por dia. NEXT_PUBLIC_ porque o
 * mesmo valor precisa valer no servidor e no navegador (senão a hora muda ao hidratar).
 */
export const APP_TIMEZONE = process.env.NEXT_PUBLIC_APP_TIMEZONE || "Europe/Madrid";

/** Lê uma variável obrigatória do servidor, com erro claro quando falta. */
export function requireServerEnv(name: string): string {
  const v = process.env[name];
  if (!v) throw new Error(`Variável de ambiente ausente: ${name}`);
  return v;
}
