import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";

export type OnboardingCounts = {
  accounts: number;
  automations: number;
  published: number;
  members: number;
};

export type OnboardingStep = {
  id: "conta" | "automacao" | "publicar" | "equipe";
  title: string;
  description: string;
  href: string;
  done: boolean;
};

/** Passos do início, na ordem em que a pessoa normalmente os faz. Função pura: testável. */
export function buildOnboardingSteps(c: OnboardingCounts): OnboardingStep[] {
  return [
    {
      id: "conta",
      title: "Conecte sua conta do Instagram",
      description: "Os comentários e o Direct passam a chegar no ChatFlow.",
      href: "/conexao-instagram",
      done: c.accounts > 0,
    },
    {
      id: "automacao",
      title: "Crie sua primeira automação",
      description: "Parta de um modelo pronto ou comece do zero.",
      href: "/automacoes",
      done: c.automations > 0,
    },
    {
      id: "publicar",
      title: "Publique a automação",
      description: "Só o que está publicado é executado. Teste antes, sem enviar nada.",
      href: "/automacoes",
      done: c.published > 0,
    },
    {
      id: "equipe",
      title: "Convide sua equipe",
      description: "Adicione quem vai atender as conversas, com o papel certo.",
      href: "/configuracoes",
      done: c.members > 1,
    },
  ];
}

/** Lê o que já foi feito neste espaço de trabalho (RLS aplicado) e monta os passos. */
export async function onboardingProgress(db: SupabaseClient, workspaceId: string): Promise<OnboardingStep[]> {
  const count = (q: PromiseLike<{ count: number | null }>) => q.then((r) => r.count ?? 0);
  const [accounts, automations, published, members] = await Promise.all([
    count(db.from("connected_accounts").select("id", { count: "exact", head: true }).eq("workspace_id", workspaceId).eq("status", "active")),
    count(db.from("automations").select("id", { count: "exact", head: true }).eq("workspace_id", workspaceId)),
    count(db.from("automations").select("id", { count: "exact", head: true }).eq("workspace_id", workspaceId).neq("status", "draft")),
    count(db.from("workspace_members").select("user_id", { count: "exact", head: true }).eq("workspace_id", workspaceId)),
  ]);
  return buildOnboardingSteps({ accounts, automations, published, members });
}
