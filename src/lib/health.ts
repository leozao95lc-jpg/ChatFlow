/**
 * Saúde do sistema: regras que transformam os dados operacionais em sinais
 * "ok / atenção / problema". Função pura para ser testada sem banco.
 */

export type HealthLevel = "ok" | "warning" | "danger";
export type HealthCheck = { id: string; label: string; level: HealthLevel; detail: string };

export type HealthInput = {
  /** Consulta automática do Direct ligada (DIRECT_AUTO_POLL=on). Padrão: desligada. */
  autoPoll?: boolean;
  accounts: {
    username: string;
    status: "active" | "error" | "revoked";
    lastPolledAt: string | null;
    lastError: string | null;
    rateLimitedUntil?: string | null;
    usagePct?: number | null;
  }[];
  /** Eventos ainda não processados há mais de 5 minutos. */
  stuckEvents: number;
  /** Execuções esperando com horário de retomada vencido há mais de 5 minutos. */
  overdueExecutions: number;
  failedEvents24h: number;
  failedExecutions24h: number;
  /** Automações pausadas pelo disjuntor (falhas em sequência) e ainda pausadas. */
  autoPaused: number;
};

/** O agendador roda a cada minuto; 5 min sem consulta já indica parada. */
export const POLL_STALE_MIN = 5;

const minutesSince = (iso: string, now: Date) => (now.getTime() - new Date(iso).getTime()) / 60_000;

/** "há 5 min", "há 3 h", "há 2 dias": tempo legível para quem não é técnico. */
export function formatAgo(minutes: number): string {
  const m = Math.max(0, Math.round(minutes));
  if (m < 60) return `há ${m} min`;
  const h = Math.round(m / 60);
  if (h < 24) return `há ${h} h`;
  const d = Math.round(h / 24);
  return `há ${d} ${d === 1 ? "dia" : "dias"}`;
}

export function evaluateHealth(h: HealthInput, now = new Date()): HealthCheck[] {
  const checks: HealthCheck[] = [];

  if (!h.accounts.length) {
    checks.push({ id: "account", label: "Conta do Instagram", level: "danger", detail: "Nenhuma conta conectada. Conecte em Conexão Instagram." });
  }
  for (const a of h.accounts) {
    const label = h.autoPoll ? `Consulta do Direct · @${a.username}` : `Conta @${a.username}`;
    if (a.status === "revoked") {
      checks.push({ id: `poll-${a.username}`, label, level: "warning", detail: "Conta desconectada. Para voltar: Conexão Instagram → Conectar conta." });
    } else if (a.status === "error") {
      checks.push({ id: `poll-${a.username}`, label, level: "danger", detail: `Token recusado pela Meta. Conecte em Conexão Instagram. ${a.lastError ?? ""}`.trim() });
    } else if (a.rateLimitedUntil && new Date(a.rateLimitedUntil) > now) {
      const until = new Date(a.rateLimitedUntil).toISOString().slice(11, 16);
      checks.push({
        id: `poll-${a.username}`, label, level: "warning",
        detail: `A Meta limitou as chamadas. Consulta e envios pausados até ${until} (UTC) e retomam sozinhos; mensagens pendentes saem depois.`,
      });
    } else if (!h.autoPoll) {
      const last = a.lastPolledAt ? formatAgo(minutesSince(a.lastPolledAt, now)) : "nunca";
      const usage = a.usagePct != null ? ` Cota da Meta usada: ${a.usagePct}%.` : "";
      checks.push({
        id: `poll-${a.username}`, label, level: "ok",
        detail: `Conectada. Direct buscado manualmente (consulta automática desligada para poupar a cota). Última busca: ${last}.${usage}`,
      });
    } else if (!a.lastPolledAt) {
      checks.push({ id: `poll-${a.username}`, label, level: "danger", detail: "Ainda não houve consulta do Direct nesta conta. Use Buscar Direct agora na caixa de entrada." });
    } else {
      const m = minutesSince(a.lastPolledAt, now);
      if (m > POLL_STALE_MIN) {
        checks.push({
          id: `poll-${a.username}`, label, level: "danger",
          detail: `Última consulta ${formatAgo(m)}. ${a.lastError ? `Último erro: ${a.lastError}` : "Verifique a conexão em Conexão Instagram."}`,
        });
      } else if (a.lastError) {
        checks.push({ id: `poll-${a.username}`, label, level: "warning", detail: `Consultando, mas a última tentativa falhou: ${a.lastError}` });
      } else if ((a.usagePct ?? 0) >= 75) {
        checks.push({ id: `poll-${a.username}`, label, level: "warning", detail: `Funcionando, mas a cota de chamadas da Meta está em ${a.usagePct}%: consulta espaçada para 3 min.` });
      } else {
        checks.push({
          id: `poll-${a.username}`, label, level: "ok",
          detail: `Última consulta ${formatAgo(m)}.${a.usagePct != null ? ` Cota da Meta usada: ${a.usagePct}%.` : ""}`,
        });
      }
    }
  }

  checks.push(
    h.stuckEvents > 0
      ? { id: "events", label: "Processamento de eventos", level: "danger", detail: `${h.stuckEvents} evento(s) parado(s) há mais de 5 min sem processar.` }
      : { id: "events", label: "Processamento de eventos", level: "ok", detail: "Nada parado na fila." },
  );
  checks.push(
    h.overdueExecutions > 0
      ? { id: "resume", label: "Retomada de esperas", level: "danger", detail: `${h.overdueExecutions} execução(ões) deveriam ter retomado há mais de 5 min.` }
      : { id: "resume", label: "Retomada de esperas", level: "ok", detail: "Nenhuma espera atrasada." },
  );
  checks.push(
    h.failedExecutions24h > 0 || h.failedEvents24h > 0
      ? {
          id: "failures",
          label: "Falhas nas últimas 24 h",
          level: "warning",
          detail: `${h.failedExecutions24h} execução(ões) e ${h.failedEvents24h} evento(s) com falha. Veja a lista abaixo.`,
        }
      : { id: "failures", label: "Falhas nas últimas 24 h", level: "ok", detail: "Nenhuma falha." },
  );
  checks.push(
    h.autoPaused > 0
      ? { id: "breaker", label: "Pausas automáticas", level: "danger", detail: `${h.autoPaused} automação(ões) pausada(s) por excesso de falhas. Corrija e reative.` }
      : { id: "breaker", label: "Pausas automáticas", level: "ok", detail: "Nenhuma automação pausada por falhas." },
  );
  return checks;
}

export function overallLevel(checks: HealthCheck[]): HealthLevel {
  if (checks.some((c) => c.level === "danger")) return "danger";
  if (checks.some((c) => c.level === "warning")) return "warning";
  return "ok";
}
