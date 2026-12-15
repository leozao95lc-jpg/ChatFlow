"use server";

import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";

/**
 * Entrar (ou criar conta) com o Facebook. O Supabase cuida do fluxo OAuth; o
 * retorno cai em /auth/callback, que troca o código por uma sessão.
 */
export async function signInWithFacebook(): Promise<void> {
  const h = await headers();
  const host = h.get("x-forwarded-host") ?? h.get("host") ?? "localhost:3000";
  const proto = h.get("x-forwarded-proto") ?? (host.startsWith("localhost") ? "http" : "https");

  const supabase = await createClient();
  const { data, error } = await supabase.auth.signInWithOAuth({
    provider: "facebook",
    options: {
      redirectTo: `${proto}://${host}/auth/callback?next=/dashboard`,
      scopes: "email public_profile",
    },
  });
  if (error || !data.url) redirect("/login?erro=facebook");
  redirect(data.url);
}
