/**
 * Planos e limites. Hoje há só o plano gratuito, sem cobrança. Para criar um plano
 * pago: acrescentar o identificador aqui e na migration (check de workspaces.plan).
 */

export type PlanId = "gratis";

export type LimitKey = "contas" | "automacoes" | "membros";

export type PlanDef = {
  id: PlanId;
  name: string;
  description: string;
  limits: Record<LimitKey, number>;
};

export const PLANS: Record<PlanId, PlanDef> = {
  gratis: {
    id: "gratis",
    name: "Gratuito",
    description: "Para testar e usar a operação completa da sua equipe, sem custo.",
    limits: { contas: 2, automacoes: 20, membros: 5 },
  },
};

export const DEFAULT_PLAN: PlanId = "gratis";

const LIMIT_LABEL: Record<LimitKey, { singular: string; plural: string; action: string }> = {
  contas: { singular: "conta do Instagram", plural: "contas do Instagram", action: "Desconecte uma conta antes de conectar outra." },
  automacoes: { singular: "automação", plural: "automações", action: "Exclua uma automação antes de criar outra." },
  membros: { singular: "pessoa na equipe", plural: "pessoas na equipe", action: "Remova uma pessoa antes de adicionar outra." },
};

/** Plano de um espaço de trabalho. Valor desconhecido cai no plano padrão. */
export function planOf(id: string | null | undefined): PlanDef {
  return (id && id in PLANS ? PLANS[id as PlanId] : PLANS[DEFAULT_PLAN]);
}

export type LimitCheck = { allowed: boolean; limit: number; used: number; message: string | null };

/** Mensagem para quem atingiu o limite de um item. */
export function limitMessage(plan: PlanDef, key: LimitKey): string {
  const limit = plan.limits[key];
  const label = LIMIT_LABEL[key];
  return `O plano ${plan.name} permite até ${limit} ${limit === 1 ? label.singular : label.plural}. ${label.action}`;
}

/** Confere se mais um item cabe no plano. `used` é a quantidade atual. */
export function checkLimit(plan: PlanDef, key: LimitKey, used: number): LimitCheck {
  const limit = plan.limits[key];
  if (used < limit) return { allowed: true, limit, used, message: null };
  return { allowed: false, limit, used, message: limitMessage(plan, key) };
}
