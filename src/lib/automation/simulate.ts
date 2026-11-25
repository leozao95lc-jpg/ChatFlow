import { matchKeywords, matchRoute, normalize } from "./keyword";
import { renderText } from "./variables";
import { waitHours } from "./validate";
import {
  handlesFor,
  type ButtonConfig,
  type CommentConfig,
  type ConditionConfig,
  type FlowGraph,
  type KeywordConfig,
  type MessageConfig,
  type QuestionConfig,
  type RouterConfig,
  type TagConfig,
  type TriggerConfig,
  type WaitConfig,
} from "./types";

/**
 * Simulação de um fluxo, SEM enviar nada. Usada pelo botão "Testar" do editor.
 * Onde o caminho depende do contato (botão, pergunta, IA), a simulação para e
 * pede a escolha; a interface chama de novo com a escolha incluída.
 */

export type SimContact = { tags: string[]; status: string; source: string; username?: string | null };
export type SimStep = { nodeKey: string; tone: "info" | "send" | "branch" | "end" | "warn"; text: string };
export type SimResult = {
  steps: SimStep[];
  pending: { nodeKey: string; question: string; options: { handle: string; label: string }[] } | null;
};

const MAX_STEPS = 100;

export function simulate(
  graph: FlowGraph,
  input: string,
  contact: SimContact,
  choices: Record<string, string>,
): SimResult {
  const steps: SimStep[] = [];
  const byKey = new Map(graph.nodes.map((n) => [n.key, n]));
  const next = (key: string, handle: string) =>
    graph.edges.find((e) => e.source === key && (e.handle ?? "next") === handle)?.target ?? null;

  const trigger = graph.nodes.find((n) => n.type === "trigger");
  if (!trigger) return { steps: [{ nodeKey: "", tone: "warn", text: "Sem Gatilho: o fluxo não inicia." }], pending: null };

  const event = (trigger.config as TriggerConfig).event;
  steps.push({
    nodeKey: trigger.key,
    tone: "info",
    text: event === "comment" ? `Comentário recebido: "${input}"` : `Mensagem recebida no Direct: "${input}"`,
  });

  let privateReplyUsed = false;
  let current = next(trigger.key, "next");
  let lastText = input;
  const tags = new Set(contact.tags.map((t) => t.toLowerCase()));
  // Na simulação, {usuario} aparece com um @ de exemplo.
  const r = (t: string) => renderText(t, { username: contact.username === undefined ? "contato_exemplo" : contact.username });

  for (let i = 0; current && i < MAX_STEPS; i++) {
    const n = byKey.get(current)!;
    if (!n) break;
    let handle = "next";
    const choose = (question: string) => {
      const options = handlesFor(n).map((h) => ({ handle: h.id, label: h.label ?? h.id }));
      return choices[n.key] && options.some((o) => o.handle === choices[n.key]) ? choices[n.key] : { question, options };
    };

    switch (n.type) {
      case "keyword": {
        const c = n.config as KeywordConfig;
        const ok = matchKeywords(lastText, c);
        handle = ok ? "match" : "no_match";
        steps.push({ nodeKey: n.key, tone: "branch", text: ok ? `Palavra-chave encontrada (${c.keywords.join(", ")})` : "Nenhuma palavra-chave encontrada" });
        break;
      }
      case "router": {
        const c = n.config as RouterConfig;
        const idx = matchRoute(lastText, c);
        handle = idx >= 0 ? `route_${idx}` : "no_match";
        steps.push({
          nodeKey: n.key,
          tone: "branch",
          text: idx >= 0 ? `Grupo ${idx + 1} encontrado (${c.routes[idx].keywords.filter((k) => k.trim()).join(", ")})` : "Nenhum grupo de palavras encontrado",
        });
        break;
      }
      case "comment": {
        const c = n.config as CommentConfig;
        const replies = c.replies.filter((r) => r.trim());
        steps.push({ nodeKey: n.key, tone: "send", text: `Resposta pública no comentário: "${r(replies[0] ?? "")}"${replies.length > 1 ? ` (uma de ${replies.length} variações, sorteada)` : ""}` });
        break;
      }
      case "message": {
        const c = n.config as MessageConfig;
        const how = event === "comment" && !privateReplyUsed ? "Resposta privada ao comentário" : "Mensagem no Direct";
        privateReplyUsed = true;
        const btn = c.button?.url ? ` [botão "${c.button.title}" → ${c.button.url}]` : "";
        steps.push({ nodeKey: n.key, tone: "send", text: `${how}: "${r(c.text)}"${btn}` });
        break;
      }
      case "question":
      case "button": {
        const c = n.config as QuestionConfig | ButtonConfig;
        privateReplyUsed = true;
        const extra = n.type === "button" ? ` [${(c as ButtonConfig).options.join("] [")}]` : "";
        steps.push({ nodeKey: n.key, tone: "send", text: `${n.type === "button" ? "Botões" : "Pergunta"}: "${r(c.text)}"${extra}` });
        const pick = choose(n.type === "button" ? "Qual botão o contato toca?" : "O contato responde?");
        if (typeof pick !== "string") return { steps, pending: { nodeKey: n.key, ...pick } };
        handle = pick;
        if (pick === "no_reply") {
          steps.push({ nodeKey: n.key, tone: "info", text: `Sem resposta em ${c.timeoutHours} h` });
        } else {
          const label = handlesFor(n).find((h) => h.id === pick)?.label ?? pick;
          lastText = n.type === "button" ? label : "(resposta do contato)";
          steps.push({ nodeKey: n.key, tone: "info", text: n.type === "button" ? `Contato tocou em "${label}"` : "Contato respondeu" });
        }
        break;
      }
      case "condition": {
        const c = n.config as ConditionConfig;
        const v = normalize(c.value);
        const ok =
          c.rule === "has_tag"
            ? tags.has(v)
            : c.rule === "status_is"
              ? contact.status === c.value
              : c.rule === "source_is"
                ? contact.source === c.value
                : normalize(lastText).includes(v);
        handle = ok ? "true" : "false";
        steps.push({ nodeKey: n.key, tone: "branch", text: `Condição: ${ok ? "sim" : "não"}` });
        break;
      }
      case "wait": {
        const c = n.config as WaitConfig;
        const h = waitHours(c);
        steps.push({ nodeKey: n.key, tone: "info", text: `Aguarda ${c.amount} ${c.unit === "minutes" ? "min" : "h"}${h >= 1 && c.unit === "minutes" ? ` (${h.toFixed(1)} h)` : ""}` });
        break;
      }
      case "ai": {
        privateReplyUsed = true;
        steps.push({ nodeKey: n.key, tone: "send", text: "IA responde com base na base de conhecimento (resposta real só na Fase 7)" });
        const pick = choose("A IA consegue resolver?");
        if (typeof pick !== "string") return { steps, pending: { nodeKey: n.key, ...pick } };
        handle = pick;
        break;
      }
      case "tag": {
        const c = n.config as TagConfig;
        if (c.action === "add") tags.add(c.tag.toLowerCase());
        else tags.delete(c.tag.toLowerCase());
        steps.push({ nodeKey: n.key, tone: "info", text: `Etiqueta "${c.tag}" ${c.action === "add" ? "adicionada" : "removida"}` });
        break;
      }
      case "handoff":
        steps.push({ nodeKey: n.key, tone: "end", text: "Conversa transferida para a equipe; automação pausada" });
        return { steps, pending: null };
      case "end":
        steps.push({ nodeKey: n.key, tone: "end", text: "Fim do fluxo" });
        return { steps, pending: null };
      default:
        break;
    }
    current = next(n.key, handle);
    if (!current) steps.push({ nodeKey: n.key, tone: "end", text: "Fim do fluxo (saída sem continuação)" });
  }
  if (steps.length >= MAX_STEPS) steps.push({ nodeKey: "", tone: "warn", text: "Simulação interrompida: passos demais." });
  return { steps, pending: null };
}
