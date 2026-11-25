import "server-only";
import { createAdminClient } from "@/lib/supabase/admin";
import { Engine, type EngineSummary } from "./engine";
import { metaMessenger } from "./messenger-meta";
import { SupabaseRepo } from "./repo-supabase";
import { newLinkCode, trackingBaseUrl } from "@/lib/links";

/** Roda o motor uma vez: eventos novos + execuções cuja espera venceu. */
export async function runEngine(opts?: { maxEvents?: number; maxDue?: number }): Promise<EngineSummary> {
  const engine = new Engine({
    repo: new SupabaseRepo(createAdminClient()),
    messenger: metaMessenger,
    linkBase: trackingBaseUrl(),
    newLinkCode,
  });
  return engine.run(opts);
}
