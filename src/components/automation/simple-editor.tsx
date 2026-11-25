"use client";

import { useEffect, useMemo, useState, useTransition } from "react";
import Link from "next/link";
import {
  ArrowLeft,
  CircleAlert,
  CircleCheck,
  History,
  ImageIcon,
  Link2,
  Megaphone,
  MessageCircle,
  Pause,
  Play,
  Plus,
  Rocket,
  Save,
  Send,
  Sparkles,
  Tag,
  Workflow,
  X,
} from "lucide-react";
import { publishAutomation, saveAutomation, setAutomationStatus } from "@/app/(app)/automacoes/actions";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input, Select, Textarea } from "@/components/ui/input";
import { buildSimpleGraph, SIMPLE_FIELD_BY_NODE, SIMPLE_MODELS, type SimpleConfig } from "@/lib/automation/simple";
import { LIMITS, PLACEHOLDER_LINK } from "@/lib/automation/types";
import { validateGraph } from "@/lib/automation/validate";
import { renderText } from "@/lib/automation/variables";
import { cn, formatDateTime } from "@/lib/utils";
import { MediaPicker } from "./media-picker";
import { TestModeCard } from "./test-mode";

type Props = {
  id: string;
  name: string;
  status: "draft" | "active" | "paused";
  publishedVersion: number | null;
  publishedAt: string | null;
  hasUnpublishedChanges: boolean;
  config: SimpleConfig;
  accounts: { id: string; username: string | null }[];
  testMode: boolean;
  testUsernames: string[];
};

type FieldKey = "posts" | "keywords" | "replies" | "message" | "tag";

const STATUS = {
  draft: { label: "Rascunho", variant: "neutral" },
  active: { label: "Ativa", variant: "success" },
  paused: { label: "Pausada", variant: "warning" },
} as const;

const SAMPLE_USER = "maria.silva";

/** Caixa numerada do formulário. */
function Step({
  n,
  icon: Icon,
  title,
  subtitle,
  issues,
  children,
}: {
  n: number;
  icon: typeof Tag;
  title: string;
  subtitle: string;
  issues: { level: string; message: string }[];
  children: React.ReactNode;
}) {
  const hasError = issues.some((i) => i.level === "error");
  return (
    <section className={cn("rounded-2xl border bg-surface p-5 shadow-sm transition-colors", hasError && "border-danger/50")}>
      <header className="mb-4 flex items-start gap-3">
        <span className="flex size-9 shrink-0 items-center justify-center rounded-xl bg-primary/15 text-primary">
          <Icon className="size-4" />
        </span>
        <div className="min-w-0">
          <p className="text-[11px] font-semibold uppercase tracking-wider text-muted">Passo {n}</p>
          <h2 className="text-base font-semibold leading-tight">{title}</h2>
          <p className="mt-0.5 text-xs text-muted">{subtitle}</p>
        </div>
      </header>
      <div className="space-y-3">{children}</div>
      {issues.length > 0 && (
        <ul className="mt-3 space-y-1">
          {issues.map((i, k) => (
            <li key={k} className={cn("flex items-start gap-1.5 text-xs", i.level === "error" ? "text-danger" : "text-warning")}>
              <CircleAlert className="mt-0.5 size-3.5 shrink-0" /> {i.message}
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

/** Modelos clicáveis: preenchem a caixa com um texto pronto. */
function Models({ items, onPick, label = "Modelos" }: { items: readonly string[]; onPick: (v: string) => void; label?: string }) {
  return (
    <div className="flex flex-wrap items-center gap-1.5">
      <span className="flex items-center gap-1 text-[11px] text-muted">
        <Sparkles className="size-3" /> {label}:
      </span>
      {items.map((m) => (
        <button
          key={m}
          type="button"
          onClick={() => onPick(m)}
          className="max-w-full truncate rounded-full border bg-surface-2 px-2.5 py-1 text-[11px] text-foreground transition-colors hover:border-primary/60 hover:bg-primary/10"
          title={m}
        >
          {m.length > 42 ? `${m.slice(0, 40)}…` : m}
        </button>
      ))}
    </div>
  );
}

function Counter({ value, max }: { value: string; max: number }) {
  return <span className={cn("text-[11px] tabular-nums", value.length > max ? "text-danger" : "text-muted")}>{value.length}/{max}</span>;
}

export function SimpleAutomationEditor(props: Props) {
  const [name, setName] = useState(props.name);
  const [c, setC] = useState<SimpleConfig>(props.config);
  const [kwDraft, setKwDraft] = useState("");
  const [pickPosts, setPickPosts] = useState(props.config.mediaIds.length > 0);
  const [status, setStatus] = useState(props.status);
  const [testMode, setTestMode] = useState(props.testMode);
  const [published, setPublished] = useState({ version: props.publishedVersion, at: props.publishedAt });
  const [notice, setNotice] = useState<{ tone: "ok" | "error"; text: string } | null>(null);
  const [pending, start] = useTransition();

  const set = (patch: Partial<SimpleConfig>) => setC((prev) => ({ ...prev, ...patch }));
  const graph = useMemo(() => buildSimpleGraph(c), [c]);
  const snapshot = useMemo(() => JSON.stringify({ name, c }), [name, c]);
  const [savedSnapshot, setSavedSnapshot] = useState(snapshot);
  const [publishedSnapshot, setPublishedSnapshot] = useState(props.hasUnpublishedChanges ? null : snapshot);
  const dirty = snapshot !== savedSnapshot;
  const unpublished = published.version == null || snapshot !== publishedSnapshot;

  // Erros do validador, mostrados na caixa certa.
  const issues = useMemo(() => validateGraph(graph), [graph]);
  const byField = useMemo(() => {
    const m: Record<FieldKey, { level: string; message: string }[]> = { posts: [], keywords: [], replies: [], message: [], tag: [] };
    for (const i of issues) {
      const f = (i.nodeKey && SIMPLE_FIELD_BY_NODE[i.nodeKey]) || null;
      // Avisos do fluxo como um todo (ex.: "sem palavra-chave") viram aviso das palavras.
      if (f) m[f].push(i);
      else if (i.level === "error") m.keywords.push(i);
    }
    return m;
  }, [issues]);
  const errorCount = issues.filter((i) => i.level === "error").length;

  useEffect(() => {
    const h = (e: BeforeUnloadEvent) => {
      if (dirty) e.preventDefault();
    };
    window.addEventListener("beforeunload", h);
    return () => window.removeEventListener("beforeunload", h);
  }, [dirty]);

  // ---------- palavras-chave (etiquetas) ----------
  const addKeywords = (raw: string) => {
    const words = raw
      .split(/[,\n]/)
      .map((w) => w.trim())
      .filter(Boolean);
    if (!words.length) return;
    const lower = new Set(c.keywords.map((k) => k.toLowerCase()));
    set({ keywords: [...c.keywords, ...words.filter((w) => !lower.has(w.toLowerCase()))].slice(0, LIMITS.keywords) });
    setKwDraft("");
  };
  const removeKeyword = (k: string) => set({ keywords: c.keywords.filter((x) => x !== k) });

  // ---------- respostas públicas ----------
  const replies = c.replies.length ? c.replies : [];
  const setReply = (i: number, v: string) => set({ replies: replies.map((r, j) => (j === i ? v : r)) });
  const addReply = (v = "") => replies.length < LIMITS.commentReplies && set({ replies: [...replies, v] });

  // ---------- salvar / publicar ----------
  const save = () =>
    start(async () => {
      const r = await saveAutomation(props.id, name, graph);
      if (r.ok) {
        setSavedSnapshot(snapshot);
        setNotice({ tone: "ok", text: `Rascunho salvo às ${formatDateTime(r.savedAt!).split(", ")[1] ?? ""}` });
      } else setNotice({ tone: "error", text: r.message ?? "Erro ao salvar." });
    });

  const publish = () =>
    start(async () => {
      if (dirty) {
        const s = await saveAutomation(props.id, name, graph);
        if (!s.ok) return setNotice({ tone: "error", text: s.message ?? "Erro ao salvar." });
        setSavedSnapshot(snapshot);
      }
      const r = await publishAutomation(props.id);
      if (r.ok) {
        setStatus("active");
        setPublished({ version: r.version ?? null, at: new Date().toISOString() });
        setPublishedSnapshot(snapshot);
        setNotice({ tone: "ok", text: `Publicada (versão ${r.version}) e ativa.` });
      } else setNotice({ tone: "error", text: r.message ?? "Erro ao publicar." });
    });

  const toggleStatus = (next: "active" | "paused") =>
    start(async () => {
      const r = await setAutomationStatus(props.id, next);
      if (r.ok) {
        setStatus(next);
        setNotice({ tone: "ok", text: next === "paused" ? "Automação pausada." : "Automação ativada." });
      } else setNotice({ tone: "error", text: r.message ?? "Erro." });
    });

  useEffect(() => {
    const h = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key === "s") {
        e.preventDefault();
        if (!pending) save();
      }
    };
    window.addEventListener("keydown", h);
    return () => window.removeEventListener("keydown", h);
  });

  // ---------- prévia ----------
  const previewReply = renderText(replies.find((r) => r.trim()) ?? "", { username: SAMPLE_USER });
  const previewMessage = renderText(c.message, { username: SAMPLE_USER });
  const previewKeyword = c.keywords[0] ?? "quero";

  return (
    <div className="flex min-h-[calc(100vh-3.5rem)] flex-col">
      {/* Barra superior */}
      <div className="sticky top-0 z-10 flex flex-wrap items-center gap-2 border-b bg-background/90 px-4 py-2.5 backdrop-blur lg:px-8">
        <Link href="/automacoes" className="rounded-lg p-1.5 text-muted hover:bg-surface-2 hover:text-foreground" aria-label="Voltar">
          <ArrowLeft className="size-4" />
        </Link>
        <Input value={name} onChange={(e) => setName(e.target.value)} maxLength={120} className="h-8 max-w-xs font-medium" aria-label="Nome da automação" />
        <Badge variant={STATUS[status].variant}>{STATUS[status].label}</Badge>
        {published.version != null && (
          <span className="hidden text-xs text-muted md:inline">
            v{published.version}
            {unpublished && " · alterações não publicadas"}
          </span>
        )}
        <div className="ml-auto flex flex-wrap items-center gap-2">
          {notice && <span className={cn("text-xs", notice.tone === "ok" ? "text-success" : "text-danger")}>{notice.text}</span>}
          <Link href={`/automacoes/${props.id}/execucoes`} className="inline-flex h-8 items-center gap-1.5 rounded-lg px-2.5 text-xs text-muted hover:bg-surface-2 hover:text-foreground">
            <History className="size-3.5" /> Execuções
          </Link>
          <Link
            href={`/automacoes/${props.id}?modo=avancado`}
            className="inline-flex h-8 items-center gap-1.5 rounded-lg px-2.5 text-xs text-muted hover:bg-surface-2 hover:text-foreground"
            title="Abre o desenho do fluxo, com todos os blocos"
          >
            <Workflow className="size-3.5" /> Editor avançado
          </Link>
          {status === "active" && (
            <Button variant="secondary" size="sm" disabled={pending} onClick={() => toggleStatus("paused")}>
              <Pause /> Pausar
            </Button>
          )}
          {status === "paused" && published.version != null && (
            <Button variant="secondary" size="sm" disabled={pending} onClick={() => toggleStatus("active")}>
              <Play /> Ativar
            </Button>
          )}
          <Button variant="secondary" size="sm" disabled={pending || !dirty} onClick={save}>
            <Save /> Salvar
          </Button>
          <Button size="sm" disabled={pending || errorCount > 0 || (!unpublished && status === "active")} onClick={publish} title={errorCount ? "Corrija os itens em vermelho" : undefined}>
            <Rocket /> {pending ? "Aguarde…" : "Publicar"}
          </Button>
        </div>
      </div>

      <div className="mx-auto grid w-full max-w-6xl flex-1 grid-cols-1 gap-6 px-4 py-6 lg:grid-cols-[minmax(0,1fr)_340px] lg:px-8">
        {/* Formulário */}
        <div className="space-y-4">
          <Step n={1} icon={ImageIcon} title="Em quais publicações?" subtitle="Onde o ChatFlow vai olhar os comentários." issues={byField.posts}>
            {props.accounts.length > 1 && (
              <Select value={c.accountId ?? ""} onChange={(e) => set({ accountId: e.target.value || null, mediaIds: [] })}>
                <option value="">Todas as contas conectadas</option>
                {props.accounts.map((a) => (
                  <option key={a.id} value={a.id}>
                    @{a.username ?? a.id}
                  </option>
                ))}
              </Select>
            )}
            <div className="grid grid-cols-2 gap-2">
              {[
                { all: true, title: "Todas", text: "Inclusive as que você publicar depois" },
                { all: false, title: "Escolher", text: "Só os posts que você marcar" },
              ].map((o) => {
                const active = o.all ? !pickPosts : pickPosts;
                return (
                  <button
                    key={o.title}
                    type="button"
                    onClick={() => {
                      setPickPosts(!o.all);
                      if (o.all) set({ mediaIds: [] });
                    }}
                    className={cn("rounded-xl border p-3 text-left transition-colors", active ? "border-primary bg-primary/10" : "hover:bg-surface-2")}
                  >
                    <p className="text-sm font-medium">{o.title}</p>
                    <p className="text-[11px] text-muted">{o.text}</p>
                  </button>
                );
              })}
            </div>
            {pickPosts && (
              <>
                <MediaPicker accountId={c.accountId} selected={c.mediaIds} onChange={(ids) => set({ mediaIds: ids })} />
                {c.mediaIds.length === 0 && <p className="text-xs text-warning">Nenhum post marcado: enquanto isso, vale para todas as publicações.</p>}
              </>
            )}
          </Step>

          <Step
            n={2}
            icon={MessageCircle}
            title="Quais palavras no comentário?"
            subtitle="Quem comentar uma delas recebe a mensagem. Maiúsculas, acentos e letras repetidas não importam: “quero” já pega QUERO, Quero e querooo."
            issues={byField.keywords}
          >
            <div className="flex min-h-11 flex-wrap items-center gap-1.5 rounded-xl border bg-surface-2 px-2 py-1.5 focus-within:ring-2 focus-within:ring-primary/60">
              {c.keywords.map((k) => (
                <span key={k} className="inline-flex items-center gap-1 rounded-full bg-primary/15 px-2.5 py-1 text-xs font-medium text-primary">
                  {k}
                  <button type="button" onClick={() => removeKeyword(k)} aria-label={`Remover ${k}`} className="rounded-full hover:text-danger">
                    <X className="size-3" />
                  </button>
                </span>
              ))}
              <input
                value={kwDraft}
                onChange={(e) => (e.target.value.includes(",") ? addKeywords(e.target.value) : setKwDraft(e.target.value))}
                onKeyDown={(e) => {
                  if (e.key === "Enter") {
                    e.preventDefault();
                    addKeywords(kwDraft);
                  } else if (e.key === "Backspace" && !kwDraft && c.keywords.length) removeKeyword(c.keywords[c.keywords.length - 1]);
                }}
                onBlur={() => addKeywords(kwDraft)}
                placeholder={c.keywords.length ? "Adicionar outra…" : "Digite uma palavra e aperte Enter"}
                className="min-w-40 flex-1 bg-transparent px-1 py-1 text-sm outline-none placeholder:text-muted"
                aria-label="Nova palavra-chave"
              />
            </div>
            <Models items={SIMPLE_MODELS.keywords.filter((k) => !c.keywords.some((x) => x.toLowerCase() === k))} onPick={(k) => addKeywords(k)} label="Sugestões" />
          </Step>

          <Step
            n={3}
            icon={Megaphone}
            title="Resposta no comentário (pública)"
            subtitle="Todo mundo vê. Com mais de uma, o ChatFlow sorteia — respostas sempre iguais parecem spam para o Instagram. Use {usuario} para marcar a pessoa."
            issues={byField.replies}
          >
            {replies.length === 0 && <p className="rounded-xl border border-dashed p-3 text-xs text-muted">Sem resposta pública: só a mensagem no Direct.</p>}
            {replies.map((r, i) => (
              <div key={i} className="flex items-start gap-2">
                <div className="flex-1">
                  <Input value={r} onChange={(e) => setReply(i, e.target.value)} placeholder="Ex.: {usuario} te mandei no Direct! 📩" />
                  <div className="mt-0.5 text-right">
                    <Counter value={r} max={LIMITS.commentReply} />
                  </div>
                </div>
                <Button type="button" variant="ghost" size="icon" aria-label="Remover resposta" onClick={() => set({ replies: replies.filter((_, j) => j !== i) })}>
                  <X />
                </Button>
              </div>
            ))}
            {replies.length < LIMITS.commentReplies && (
              <Button type="button" variant="secondary" size="sm" onClick={() => addReply()}>
                <Plus /> Adicionar resposta
              </Button>
            )}
            <Models items={SIMPLE_MODELS.replies.filter((m) => !replies.includes(m))} onPick={(m) => (replies.length < LIMITS.commentReplies ? addReply(m) : setReply(replies.length - 1, m))} />
          </Step>

          <Step n={4} icon={Send} title="Mensagem no Direct" subtitle="Chega no Direct de quem comentou, com um botão que abre o seu link." issues={byField.message}>
            <div>
              <Textarea value={c.message} rows={4} onChange={(e) => set({ message: e.target.value })} placeholder="Ex.: Oi {usuario}! Aqui está o material que você pediu 👇" />
              <div className="text-right">
                <Counter value={c.message} max={LIMITS.buttonTemplateText} />
              </div>
            </div>
            <Models items={SIMPLE_MODELS.messages} onPick={(m) => set({ message: m })} />
            <div className="grid gap-3 sm:grid-cols-[1fr_200px]">
              <label className="space-y-1">
                <span className="flex items-center gap-1 text-xs font-medium">
                  <Link2 className="size-3.5" /> Link
                </span>
                <Input
                  value={c.link === PLACEHOLDER_LINK ? "" : c.link}
                  onChange={(e) => set({ link: e.target.value.trim() })}
                  type="url"
                  placeholder="https://seu-site.com/material"
                />
              </label>
              <label className="space-y-1">
                <span className="text-xs font-medium">Texto do botão</span>
                <Input value={c.buttonTitle} onChange={(e) => set({ buttonTitle: e.target.value })} maxLength={40} placeholder="Acessar" />
              </label>
            </div>
            <Models items={SIMPLE_MODELS.buttons} onPick={(b) => set({ buttonTitle: b })} label="Botão" />
          </Step>

          <Step n={5} icon={Tag} title="Etiqueta no contato (opcional)" subtitle="Marca quem pediu, para achar depois em Contatos." issues={byField.tag}>
            <Input value={c.tag} onChange={(e) => set({ tag: e.target.value })} maxLength={LIMITS.tagName} placeholder="Ex.: lead, ebook-valencia" />
          </Step>

          <TestModeCard id={props.id} testMode={testMode} usernames={props.testUsernames} onChange={setTestMode} />
        </div>

        {/* Prévia */}
        <aside className="lg:sticky lg:top-20 lg:self-start">
          <p className="mb-2 text-xs font-medium text-muted">Prévia (com um contato de exemplo)</p>
          <div className="overflow-hidden rounded-[2rem] border-4 border-surface-2 bg-surface shadow-xl">
            <div className="border-b px-4 py-2.5 text-center text-xs font-semibold">Comentários</div>
            <div className="space-y-3 p-4 text-sm">
              <div className="flex gap-2">
                <span className="size-7 shrink-0 rounded-full bg-gradient-to-br from-pink-500 to-amber-400" />
                <div>
                  <p className="text-xs">
                    <span className="font-semibold">{SAMPLE_USER}</span> {previewKeyword.toUpperCase()}
                  </p>
                  {previewReply && (
                    <div className="mt-2 flex gap-2">
                      <span className="size-6 shrink-0 rounded-full bg-primary/30" />
                      <p className="text-xs">
                        <span className="font-semibold">você</span> {previewReply}
                      </p>
                    </div>
                  )}
                </div>
              </div>
            </div>
            <div className="border-y px-4 py-2.5 text-center text-xs font-semibold">Direct</div>
            <div className="space-y-2 p-4">
              <div className="max-w-[85%] rounded-2xl rounded-bl-md bg-surface-2 text-sm">
                <p className="whitespace-pre-wrap px-3.5 py-2.5">{previewMessage || <span className="text-muted">Sua mensagem aparece aqui</span>}</p>
                <div className="border-t px-3.5 py-2 text-center text-sm font-semibold text-primary">{c.buttonTitle || "Acessar"}</div>
              </div>
              <p className="text-[10px] text-muted">Quem não segue a conta recebe em “Solicitações de mensagem”.</p>
            </div>
          </div>
          <div className={cn("mt-3 flex items-center gap-1.5 text-xs", errorCount ? "text-danger" : "text-success")}>
            {errorCount ? <CircleAlert className="size-3.5" /> : <CircleCheck className="size-3.5" />}
            {errorCount ? `${errorCount} item(ns) para corrigir antes de publicar` : "Pronta para publicar"}
          </div>
          {testMode && <p className="mt-1 text-xs text-warning">Em modo de teste: só as contas de teste recebem.</p>}
        </aside>
      </div>
    </div>
  );
}
