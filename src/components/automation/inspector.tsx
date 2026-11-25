"use client";

import { Copy, Plus, Trash2, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Field, Input, Select, Textarea } from "@/components/ui/input";
import {
  LIMITS,
  NODE_META,
  type ButtonConfig,
  type CommentConfig,
  type ConditionConfig,
  type KeywordConfig,
  type MessageConfig,
  type NodeType,
  type QuestionConfig,
  type RouterConfig,
  type TagConfig,
  type TriggerConfig,
  type WaitConfig,
} from "@/lib/automation/types";
import type { Issue } from "@/lib/automation/validate";
import { CONTACT_SOURCE, CONTACT_STATUS } from "@/lib/labels";
import { cn } from "@/lib/utils";
import { NODE_ICON } from "./node-meta";
import { MediaPicker } from "./media-picker";

type Props = {
  nodeKey: string;
  type: NodeType;
  config: Record<string, unknown>;
  issues: Issue[];
  accounts: { id: string; username: string | null }[];
  onChange: (config: Record<string, unknown>, remapHandle?: (handle: string) => string | null) => void;
  onDuplicate: () => void;
  onDelete: () => void;
  onClose: () => void;
};

const VAR_HINT = "Use {usuario} para inserir o @ do contato.";

/** Palavras separadas por vírgula ⇄ lista. */
const splitWords = (v: string) => v.split(",").map((w) => w.trimStart());
const joinWords = (ws: string[]) => ws.join(",");

function Counter({ value, max }: { value: string; max: number }) {
  return <span className={cn("text-[11px] tabular-nums", value.length > max ? "text-danger" : "text-muted")}>{value.length}/{max}</span>;
}

function ListEditor({ items, onChange, placeholder, max, maxItems, multiline }: {
  items: string[];
  onChange: (v: string[]) => void;
  placeholder: string;
  max: number;
  maxItems: number;
  multiline?: boolean;
}) {
  return (
    <div className="space-y-2">
      {items.map((v, i) => (
        <div key={i} className="flex items-start gap-1.5">
          {multiline ? (
            <Textarea value={v} rows={2} placeholder={placeholder} onChange={(e) => onChange(items.map((x, j) => (j === i ? e.target.value : x)))} />
          ) : (
            <Input value={v} placeholder={placeholder} maxLength={max * 2} onChange={(e) => onChange(items.map((x, j) => (j === i ? e.target.value : x)))} />
          )}
          <Button type="button" variant="ghost" size="icon" aria-label="Remover" disabled={items.length <= 1} onClick={() => onChange(items.filter((_, j) => j !== i))}>
            <X />
          </Button>
        </div>
      ))}
      {items.length < maxItems && (
        <Button type="button" variant="ghost" size="sm" onClick={() => onChange([...items, ""])}>
          <Plus /> Adicionar
        </Button>
      )}
    </div>
  );
}

export function Inspector({ nodeKey, type, config, issues, accounts, onChange, onDuplicate, onDelete, onClose }: Props) {
  const set = (patch: Record<string, unknown>) => onChange({ ...config, ...patch });
  const { icon: Icon, color } = NODE_ICON[type];

  return (
    <div className="flex h-full flex-col">
      <div className="flex items-center gap-2 border-b px-4 py-3">
        <span className={cn("flex size-7 items-center justify-center rounded-md", color)}>
          <Icon className="size-4" />
        </span>
        <div className="min-w-0 flex-1">
          <p className="text-sm font-semibold">{NODE_META[type].label}</p>
          <p className="truncate text-[11px] text-muted">{NODE_META[type].description}</p>
        </div>
        <Button variant="ghost" size="icon" aria-label="Fechar" onClick={onClose}>
          <X />
        </Button>
      </div>

      <div className="flex-1 space-y-4 overflow-y-auto p-4">
        {issues.length > 0 && (
          <ul className="space-y-1.5">
            {issues.map((i, n) => (
              <li key={n} className={cn("rounded-lg border px-3 py-2 text-xs", i.level === "error" ? "border-danger/30 bg-danger/10 text-danger" : "border-warning/30 bg-warning/10 text-warning")}>
                {i.message}
              </li>
            ))}
          </ul>
        )}

        {type === "trigger" && (() => {
          const c = config as unknown as TriggerConfig;
          return (
            <>
              <Field label="Quando iniciar">
                <Select value={c.event} onChange={(e) => set({ event: e.target.value })}>
                  <option value="comment">Alguém comentar numa publicação</option>
                  <option value="direct">Alguém mandar mensagem no Direct</option>
                </Select>
              </Field>
              {accounts.length > 1 && (
                <Field label="Conta do Instagram">
                  <Select value={c.accountId ?? ""} onChange={(e) => set({ accountId: e.target.value || null })}>
                    <option value="">Primeira conta conectada</option>
                    {accounts.map((a) => (
                      <option key={a.id} value={a.id}>@{a.username ?? a.id}</option>
                    ))}
                  </Select>
                </Field>
              )}
              {c.event === "comment" && (
                <Field label="Em quais publicações">
                  <MediaPicker accountId={c.accountId} selected={c.mediaIds ?? []} onChange={(ids) => set({ mediaIds: ids })} />
                </Field>
              )}
            </>
          );
        })()}

        {type === "keyword" && (() => {
          const c = config as unknown as KeywordConfig;
          return (
            <>
              <Field label="Palavras-chave" hint="Maiúsculas e acentos não importam. Basta uma das palavras aparecer.">
                <ListEditor items={c.keywords.length ? c.keywords : [""]} onChange={(v) => set({ keywords: v })} placeholder="ex.: quero" max={60} maxItems={20} />
              </Field>
              <Field label="Como comparar">
                <Select value={c.match} onChange={(e) => set({ match: e.target.value })}>
                  <option value="contains">Contém a palavra</option>
                  <option value="exact">Texto exatamente igual</option>
                  <option value="starts_with">Começa com</option>
                </Select>
              </Field>
            </>
          );
        })()}

        {type === "router" && (() => {
          const c = config as unknown as RouterConfig;
          const routes = c.routes?.length ? c.routes : [{ keywords: [] }];
          const setRoutes = (r: RouterConfig["routes"]) => set({ routes: r });
          return (
            <>
              <Field
                label="Grupos de palavras"
                hint="Cada grupo tem a sua saída. Separe palavras do mesmo grupo por vírgula. Vale o primeiro grupo que bater; se nenhum bater, segue por “Nenhuma”."
              >
                <div className="space-y-2">
                  {routes.map((r, i) => (
                    <div key={i} className="flex items-center gap-1.5">
                      <span className="w-5 shrink-0 text-xs tabular-nums text-muted">{i + 1}.</span>
                      <Input
                        value={joinWords(r.keywords)}
                        placeholder={i === 0 ? "ex.: quero, eu quero" : "ex.: preço, valor"}
                        maxLength={300}
                        onChange={(e) => setRoutes(routes.map((x, j) => (j === i ? { keywords: splitWords(e.target.value) } : x)))}
                      />
                      <Button
                        type="button"
                        variant="ghost"
                        size="icon"
                        aria-label="Remover grupo"
                        disabled={routes.length <= 2}
                        onClick={() =>
                          onChange({ ...config, routes: routes.filter((_, j) => j !== i) }, (h) => {
                            const m = /^route_(\d+)$/.exec(h);
                            if (!m) return h;
                            const j = Number(m[1]);
                            return j === i ? null : j > i ? `route_${j - 1}` : h;
                          })
                        }
                      >
                        <X />
                      </Button>
                    </div>
                  ))}
                  {routes.length < LIMITS.routerRoutes && (
                    <Button type="button" variant="ghost" size="sm" onClick={() => setRoutes([...routes, { keywords: [] }])}>
                      <Plus /> Adicionar grupo
                    </Button>
                  )}
                </div>
              </Field>
              <Field label="Como comparar">
                <Select value={c.match} onChange={(e) => set({ match: e.target.value })}>
                  <option value="contains">Contém a palavra</option>
                  <option value="exact">Texto exatamente igual</option>
                  <option value="starts_with">Começa com</option>
                </Select>
              </Field>
            </>
          );
        })()}

        {type === "comment" && (() => {
          const c = config as unknown as CommentConfig;
          return (
            <Field label="Respostas públicas" hint={`Com mais de uma, o ChatFlow sorteia — respostas sempre iguais podem ser vistas como spam pelo Instagram. ${VAR_HINT}`}>
              <ListEditor items={c.replies.length ? c.replies : [""]} onChange={(v) => set({ replies: v })} placeholder="ex.: Te mandei no Direct!" max={LIMITS.commentReply} maxItems={5} multiline />
            </Field>
          );
        })()}

        {type === "message" && (() => {
          const c = config as unknown as MessageConfig;
          return (
            <>
              <Field label="Mensagem" hint={`Em fluxo de comentário, a primeira mensagem vai como resposta privada ao comentário. ${VAR_HINT}`}>
                <Textarea value={c.text} rows={6} onChange={(e) => set({ text: e.target.value })} placeholder="Escreva a mensagem" />
                <Counter value={c.text} max={c.button ? LIMITS.buttonTemplateText : LIMITS.messageText} />
              </Field>
              {c.button ? (
                <div className="space-y-3 rounded-lg border p-3">
                  <Field label="Texto do botão" hint="Até 20 caracteres (limite do Instagram).">
                    <Input value={c.button.title} maxLength={40} placeholder="ex.: Baixar o ebook" onChange={(e) => set({ button: { ...c.button!, title: e.target.value } })} />
                    <Counter value={c.button.title} max={LIMITS.linkButtonTitle} />
                  </Field>
                  <Field label="Link do botão" hint="Endereço completo, começando com https://. Se o Instagram recusar o botão, o link vai no texto.">
                    <Input value={c.button.url} type="url" placeholder="https://..." onChange={(e) => set({ button: { ...c.button!, url: e.target.value } })} />
                  </Field>
                  <Button type="button" variant="ghost" size="sm" onClick={() => set({ button: null })}>
                    <X /> Remover botão
                  </Button>
                </div>
              ) : (
                <Button type="button" variant="secondary" size="sm" onClick={() => set({ button: { title: "", url: "" } })}>
                  <Plus /> Adicionar botão de link
                </Button>
              )}
            </>
          );
        })()}

        {type === "question" && (() => {
          const c = config as unknown as QuestionConfig;
          return (
            <>
              <Field label="Pergunta">
                <Textarea value={c.text} rows={4} onChange={(e) => set({ text: e.target.value })} />
                <Counter value={c.text} max={LIMITS.messageText} />
              </Field>
              <Field label="Guardar a resposta como" hint="Nome do campo no contato (ex.: email). Opcional.">
                <Input value={c.saveAs} maxLength={40} onChange={(e) => set({ saveAs: e.target.value })} />
              </Field>
              <Field label="Esperar a resposta por (horas)">
                <Input type="number" min={1} max={LIMITS.maxWaitHours} value={c.timeoutHours} onChange={(e) => set({ timeoutHours: Number(e.target.value) })} />
              </Field>
            </>
          );
        })()}

        {type === "button" && (() => {
          const c = config as unknown as ButtonConfig;
          return (
            <>
              <Field label="Texto acima dos botões">
                <Textarea value={c.text} rows={3} onChange={(e) => set({ text: e.target.value })} />
              </Field>
              <Field label={`Botões (até ${LIMITS.buttonOptions}, ${LIMITS.buttonLabel} caracteres cada)`} hint="Cada botão vira uma saída no bloco.">
                <ListEditor items={c.options} onChange={(v) => set({ options: v })} placeholder="ex.: Sim, quero" max={LIMITS.buttonLabel} maxItems={LIMITS.buttonOptions} />
              </Field>
              <Field label="Esperar o toque por (horas)">
                <Input type="number" min={1} max={LIMITS.maxWaitHours} value={c.timeoutHours} onChange={(e) => set({ timeoutHours: Number(e.target.value) })} />
              </Field>
            </>
          );
        })()}

        {type === "condition" && (() => {
          const c = config as unknown as ConditionConfig;
          return (
            <>
              <Field label="Regra">
                <Select value={c.rule} onChange={(e) => set({ rule: e.target.value, value: "" })}>
                  <option value="has_tag">Contato tem a etiqueta</option>
                  <option value="status_is">Status do contato é</option>
                  <option value="source_is">Origem do contato é</option>
                  <option value="last_message_contains">Última mensagem contém</option>
                </Select>
              </Field>
              <Field label="Valor">
                {c.rule === "status_is" ? (
                  <Select value={c.value} onChange={(e) => set({ value: e.target.value })}>
                    <option value="">Selecione</option>
                    {Object.entries(CONTACT_STATUS).map(([k, v]) => <option key={k} value={k}>{v.label}</option>)}
                  </Select>
                ) : c.rule === "source_is" ? (
                  <Select value={c.value} onChange={(e) => set({ value: e.target.value })}>
                    <option value="">Selecione</option>
                    {Object.entries(CONTACT_SOURCE).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
                  </Select>
                ) : (
                  <Input value={c.value} maxLength={60} onChange={(e) => set({ value: e.target.value })} />
                )}
              </Field>
            </>
          );
        })()}

        {type === "wait" && (() => {
          const c = config as unknown as WaitConfig;
          return (
            <div className="grid grid-cols-2 gap-2">
              <Field label="Tempo">
                <Input type="number" min={1} value={c.amount} onChange={(e) => set({ amount: Number(e.target.value) })} />
              </Field>
              <Field label="Unidade">
                <Select value={c.unit} onChange={(e) => set({ unit: e.target.value })}>
                  <option value="minutes">Minutos</option>
                  <option value="hours">Horas</option>
                </Select>
              </Field>
            </div>
          );
        })()}

        {type === "ai" && (
          <Field label="Instruções para este ponto do fluxo" hint="A IA responde só com a base de conhecimento e chama a equipe quando não souber (Fase 7).">
            <Textarea value={String(config.instructions ?? "")} rows={5} onChange={(e) => set({ instructions: e.target.value })} />
          </Field>
        )}

        {type === "tag" && (() => {
          const c = config as unknown as TagConfig;
          return (
            <>
              <Field label="Ação">
                <Select value={c.action} onChange={(e) => set({ action: e.target.value })}>
                  <option value="add">Adicionar etiqueta</option>
                  <option value="remove">Remover etiqueta</option>
                </Select>
              </Field>
              <Field label="Etiqueta">
                <Input value={c.tag} maxLength={40} onChange={(e) => set({ tag: e.target.value.toLowerCase() })} placeholder="ex.: lead" />
              </Field>
            </>
          );
        })()}

        {type === "handoff" && (
          <Field label="Nota para a equipe" hint="A conversa passa para a equipe e a automação pausa.">
            <Textarea value={String(config.note ?? "")} rows={3} onChange={(e) => set({ note: e.target.value })} />
          </Field>
        )}
        {type === "end" && <p className="text-sm text-muted">O fluxo termina aqui.</p>}
      </div>

      <div className="flex gap-2 border-t p-3">
        {type !== "trigger" && (
          <>
            <Button variant="secondary" size="sm" onClick={onDuplicate}>
              <Copy /> Duplicar
            </Button>
            <Button variant="danger" size="sm" onClick={onDelete}>
              <Trash2 /> Excluir
            </Button>
          </>
        )}
        <span className="ml-auto self-center font-mono text-[10px] text-muted">{nodeKey}</span>
      </div>
    </div>
  );
}
