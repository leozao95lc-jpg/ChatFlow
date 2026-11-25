import type { FlowGraph, TriggerConfig } from "@/lib/automation/types";

/**
 * Portas do motor: tudo que ele precisa do banco (Repo) e da Meta (Messenger).
 * A lógica em engine.ts só conversa com estas interfaces, o que permite testá-la
 * por inteiro com implementações em memória.
 */

export type DispatchEvent = {
  id: string;
  workspaceId: string;
  accountIgId: string;
  contactId: string | null;
  kind: "comentario" | "mensagem" | string;
  isEcho: boolean;
  text: string | null;
  commentId: string | null;
  mediaId: string | null;
  /** Payload de resposta rápida (botão), quando o webhook informa. */
  quickReplyPayload: string | null;
  occurredAt: string;
};

export type Account = { id: string; workspaceId: string; igUserId: string };

export type ActiveAutomation = {
  id: string;
  workspaceId: string;
  name: string;
  accountId: string | null;
  triggerType: "comment" | "direct";
  triggerConfig: TriggerConfig;
  publishedVersion: number;
  testMode: boolean;
  testUsernames: string[];
};

export type ExecutionContext = {
  event: "comment" | "direct";
  /** Texto que iniciou o fluxo (comentário ou mensagem). */
  triggerText: string;
  /** Último texto recebido do contato (usado por palavra-chave e condição). */
  lastText: string;
  commentId: string | null;
  mediaId: string | null;
  privateReplyUsed: boolean;
  /** Tentativas adiadas por limite de chamadas da Meta (para desistir depois de várias). */
  rateLimitRetries?: number;
  /** Primeiro bloqueio da Meta nesta execução (para desistir depois de 24 h). */
  rateLimitedSince?: string;
  /** Código do link rastreado por bloco: reaproveitado se o envio for repetido (limite da Meta). */
  trackedLinks?: Record<string, string>;
};

export type Execution = {
  id: string;
  workspaceId: string;
  automationId: string;
  automationVersion: number;
  accountId: string;
  contactId: string;
  currentNodeKey: string | null;
  context: ExecutionContext;
  stepCount: number;
  waitingFor: "reply" | "timer" | null;
};

export type ExecutionPatch = Partial<{
  status: "running" | "waiting" | "completed" | "failed" | "skipped";
  currentNodeKey: string | null;
  context: ExecutionContext;
  waitingFor: "reply" | "timer" | null;
  resumeAt: string | null;
  error: string | null;
  finished: boolean;
  stepCount: number;
}>;

export type StepLog = { nodeKey: string | null; nodeType: string | null; status: "ok" | "skipped" | "failed" | "waiting"; detail: string };

export type ContactState = { id: string; igScopedId: string; username: string | null; status: string; source: string; tags: string[] };

export type ConversationState = {
  id: string;
  handler: "automation" | "ai" | "human";
  automationPaused: boolean;
  lastInboundAt: string | null;
  /** Última ação da equipe (assumir, pausar ou mensagem). */
  lastTeamActivityAt: string | null;
};

export interface Repo {
  claimEventsForDispatch(max: number): Promise<DispatchEvent[]>;
  claimDueExecutions(max: number): Promise<Execution[]>;
  claimWaitingReply(contactId: string): Promise<Execution | null>;
  accountByIgId(workspaceId: string, igUserId: string): Promise<Account | null>;
  activeAutomations(workspaceId: string, triggerType: "comment" | "direct"): Promise<ActiveAutomation[]>;
  automationIsActive(automationId: string): Promise<boolean>;
  versionGraph(automationId: string, version: number): Promise<FlowGraph | null>;
  hasRecentExecution(automationId: string, contactId: string, sinceIso: string, mediaId: string | null): Promise<boolean>;
  createExecution(input: Omit<Execution, "id" | "stepCount" | "currentNodeKey" | "waitingFor"> & { triggerEventId: string; currentNodeKey: string }): Promise<Execution | null>;
  createSkippedExecution(input: { workspaceId: string; automationId: string; automationVersion: number; accountId: string; contactId: string; triggerEventId: string; reason: string }): Promise<void>;
  saveExecution(id: string, patch: ExecutionPatch): Promise<void>;
  logStep(workspaceId: string, executionId: string, step: StepLog): Promise<void>;
  contact(contactId: string): Promise<ContactState | null>;
  conversation(accountId: string, contactId: string): Promise<ConversationState | null>;
  ensureConversation(workspaceId: string, accountId: string, contactId: string): Promise<string>;
  recordAutomationMessage(input: { workspaceId: string; conversationId: string; igMessageId: string | null; text: string; senderType: "automation" | "ai" }): Promise<void>;
  claimPrivateReply(workspaceId: string, commentId: string, executionId: string): Promise<boolean>;
  /** Devolve a reserva quando há certeza de que a Meta não enviou nada. */
  releasePrivateReply(commentId: string): Promise<void>;
  setTag(workspaceId: string, contactId: string, tag: string, add: boolean): Promise<void>;
  setContactField(contactId: string, key: string, value: string): Promise<void>;
  handoff(conversationId: string | null, note: string): Promise<void>;
  /** Devolve a conversa para a automação (passaram 24 h sem a equipe). */
  returnToAutomation(conversationId: string): Promise<void>;
  /** Token decifrado e id da conta no Instagram (null se não houver token). */
  accountCredentials(accountId: string): Promise<{ token: string; igUserId: string; rateLimitedUntil: string | null } | null>;
  markAccountError(accountId: string, message: string): Promise<void>;
  /** Registra bloqueio da Meta (pausa crescente: 15, 30, 60, 120 min) e devolve até quando (ISO). */
  markRateLimited(accountId: string, minMinutes: number, message: string): Promise<string | null>;
  /** Registra um link rastreado (o código já vem pronto). false = não gravou (manda o link original). */
  createTrackedLink(link: {
    code: string;
    workspaceId: string;
    automationId: string;
    executionId: string;
    contactId: string;
    mediaId: string | null;
    nodeKey: string | null;
    targetUrl: string;
  }): Promise<boolean>;
  /** A Meta aceitou a mensagem com esse link. */
  markLinkSent(code: string): Promise<void>;
  /** Chamada aceita: zera a sequência de bloqueios da conta. */
  clearRateLimit(accountId: string): Promise<void>;
  recentFailures(automationId: string, sinceIso: string): Promise<number>;
  pauseAutomation(automationId: string, reason: string): Promise<void>;
}

export type Recipient = { id: string } | { comment_id: string };

export interface Messenger {
  /** Com button: modelo de botão de link; se a Meta recusar o modelo, envia como texto (fellBack). */
  send(
    accountIgId: string,
    token: string,
    recipient: Recipient,
    text: string,
    quickReplies?: { title: string; payload: string }[],
    button?: { title: string; url: string },
  ): Promise<{ messageId: string | null; fellBack?: boolean }>;
  replyToComment(commentId: string, token: string, text: string): Promise<void>;
}
