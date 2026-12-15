"use client";

import "@xyflow/react/dist/style.css";
import { useCallback, useEffect, useMemo, useRef, useState, useTransition } from "react";
import Link from "next/link";
import {
  addEdge,
  Background,
  Controls,
  MiniMap,
  ReactFlow,
  ReactFlowProvider,
  useEdgesState,
  useNodesState,
  useReactFlow,
  type Connection,
  type Edge,
} from "@xyflow/react";
import { ArrowLeft, ListChecks, CircleAlert, CircleCheck, FlaskConical, History, Pause, Play, Rocket, Save, TriangleAlert } from "lucide-react";
import { publishAutomation, saveAutomation, setAutomationStatus } from "@/app/(app)/automacoes/actions";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { defaultConfig, NODE_META, NODE_TYPES, type FlowGraph, type NodeType } from "@/lib/automation/types";
import { validateGraph, type Issue } from "@/lib/automation/validate";
import { graphToSimple } from "@/lib/automation/simple";
import { cn, formatDateTime } from "@/lib/utils";
import { FlowNodeComponent, IssuesContext, type EditorNode } from "./flow-node";
import { Inspector } from "./inspector";
import { NODE_ICON } from "./node-meta";
import { TestPanel } from "./test-panel";
import { TestModeCard } from "./test-mode";

export type EditorProps = {
  id: string;
  name: string;
  status: "draft" | "active" | "paused";
  publishedVersion: number | null;
  publishedAt: string | null;
  hasUnpublishedChanges: boolean;
  graph: FlowGraph;
  accounts: { id: string; username: string | null }[];
  testMode: boolean;
  testUsernames: string[];
};

const nodeTypes = { flow: FlowNodeComponent };
// IA desativada por decisão do projeto (sem custo com API). O motor continua
// tratando um bloco de IA antigo como "passar para a equipe".
const PALETTE = NODE_TYPES.filter((t) => t !== "trigger" && t !== "ai");
const STATUS = {
  draft: { label: "Rascunho", variant: "neutral" },
  active: { label: "Ativa", variant: "success" },
  paused: { label: "Pausada", variant: "warning" },
} as const;

const toEditorNodes = (g: FlowGraph): EditorNode[] =>
  g.nodes.map((n) => ({
    id: n.key,
    type: "flow",
    position: { x: n.x, y: n.y },
    data: { type: n.type, config: n.config as Record<string, unknown> },
    deletable: n.type !== "trigger",
  }));
const toEditorEdges = (g: FlowGraph): Edge[] =>
  g.edges.map((e) => ({ id: `${e.source}-${e.handle ?? "next"}-${e.target}`, source: e.source, target: e.target, sourceHandle: e.handle ?? "next" }));
const toGraph = (nodes: EditorNode[], edges: Edge[]): FlowGraph => ({
  nodes: nodes.map((n) => ({ key: n.id, type: n.data.type, config: n.data.config as never, x: Math.round(n.position.x), y: Math.round(n.position.y) })),
  edges: edges.map((e) => ({ source: e.source, target: e.target, handle: e.sourceHandle ?? "next" })),
});
const newKey = (type: NodeType) => `${type}_${Math.random().toString(36).slice(2, 7)}`;

function EditorInner(props: EditorProps) {
  const [name, setName] = useState(props.name);
  const [nodes, setNodes, onNodesChange] = useNodesState<EditorNode>(toEditorNodes(props.graph));
  const [edges, setEdges, onEdgesChange] = useEdgesState<Edge>(toEditorEdges(props.graph));
  const [selected, setSelected] = useState<string | null>(null);
  const [panel, setPanel] = useState<"inspector" | "test" | "issues">("issues");
  const [highlight, setHighlight] = useState<string | null>(null);
  const [status, setStatus] = useState(props.status);
  const [testMode, setTestMode] = useState(props.testMode);
  const [published, setPublished] = useState({ version: props.publishedVersion, at: props.publishedAt });
  const [pending, start] = useTransition();
  const [notice, setNotice] = useState<{ tone: "ok" | "error"; text: string } | null>(null);
  const { screenToFlowPosition } = useReactFlow();
  const canvasRef = useRef<HTMLDivElement>(null);

  const graph = useMemo(() => toGraph(nodes, edges), [nodes, edges]);
  const snapshot = useMemo(() => JSON.stringify({ name, g: { n: graph.nodes, e: graph.edges } }), [name, graph]);
  const [savedSnapshot, setSavedSnapshot] = useState(snapshot);
  const [publishedSnapshot, setPublishedSnapshot] = useState(props.hasUnpublishedChanges ? null : snapshot);
  const dirty = snapshot !== savedSnapshot;
  const unpublished = published.version == null || snapshot !== publishedSnapshot;

  const issues = useMemo(() => validateGraph(graph), [graph]);
  // Fluxo ainda no formato do formulário: dá para voltar ao modo simples.
  const canSimple = useMemo(() => graphToSimple(graph) !== null, [graph]);
  const issuesByNode = useMemo(() => {
    const m = new Map<string, Issue[]>();
    for (const i of issues) if (i.nodeKey) m.set(i.nodeKey, [...(m.get(i.nodeKey) ?? []), i]);
    return m;
  }, [issues]);
  const errorCount = issues.filter((i) => i.level === "error").length;
  const warningCount = issues.length - errorCount;

  // Aviso ao sair com alterações não salvas
  useEffect(() => {
    const h = (e: BeforeUnloadEvent) => {
      if (dirty) e.preventDefault();
    };
    window.addEventListener("beforeunload", h);
    return () => window.removeEventListener("beforeunload", h);
  }, [dirty]);

  const onConnect = useCallback(
    (c: Connection) => {
      if (!c.source || !c.target || c.source === c.target) return;
      const target = nodes.find((n) => n.id === c.target);
      if (target?.data.type === "trigger") return;
      const handle = c.sourceHandle ?? "next";
      // Cada saída liga a um único bloco: a nova conexão substitui a anterior.
      setEdges((eds) =>
        addEdge(
          { ...c, sourceHandle: handle, id: `${c.source}-${handle}-${c.target}` },
          eds.filter((e) => !(e.source === c.source && (e.sourceHandle ?? "next") === handle)),
        ),
      );
    },
    [nodes, setEdges],
  );

  const addNode = (type: NodeType) => {
    const rect = canvasRef.current?.getBoundingClientRect();
    const pos = rect
      ? screenToFlowPosition({ x: rect.left + rect.width / 2 - 120, y: rect.top + rect.height / 2 - 40 })
      : { x: 0, y: 0 };
    const key = newKey(type);
    setNodes((ns) => [
      ...ns.map((n) => ({ ...n, selected: false })),
      { id: key, type: "flow", position: pos, data: { type, config: defaultConfig(type) as Record<string, unknown> }, selected: true },
    ]);
    setSelected(key);
    setPanel("inspector");
  };

  /** remapHandle: quando saídas mudam de posição (ex.: grupo removido), religa ou apaga as conexões. */
  const updateConfig = (key: string, config: Record<string, unknown>, remapHandle?: (handle: string) => string | null) => {
    setNodes((ns) => ns.map((n) => (n.id === key ? { ...n, data: { ...n.data, config } } : n)));
    if (remapHandle) {
      setEdges((es) =>
        es.flatMap((e) => {
          if (e.source !== key || !e.sourceHandle) return [e];
          const h = remapHandle(e.sourceHandle);
          return h === null ? [] : [{ ...e, id: `${e.source}-${h}-${e.target}`, sourceHandle: h }];
        }),
      );
    }
  };

  const duplicate = (key: string) => {
    const src = nodes.find((n) => n.id === key);
    if (!src || src.data.type === "trigger") return;
    const k = newKey(src.data.type);
    setNodes((ns) => [
      ...ns.map((n) => ({ ...n, selected: false })),
      { ...src, id: k, position: { x: src.position.x + 40, y: src.position.y + 60 }, data: structuredClone(src.data), selected: true },
    ]);
    setSelected(k);
  };

  const remove = (key: string) => {
    setNodes((ns) => ns.filter((n) => n.id !== key || n.data.type === "trigger"));
    setEdges((es) => es.filter((e) => e.source !== key && e.target !== key));
    setSelected(null);
    setPanel("issues");
  };

  const save = (then?: () => void) =>
    start(async () => {
      const r = await saveAutomation(props.id, name, graph);
      if (r.ok) {
        setSavedSnapshot(snapshot);
        setNotice({ tone: "ok", text: `Rascunho salvo às ${formatDateTime(r.savedAt!).split(", ")[1] ?? ""}` });
        then?.();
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
      } else {
        setNotice({ tone: "error", text: r.message ?? "Erro ao publicar." });
        setPanel("issues");
      }
    });

  const toggleStatus = (next: "active" | "paused") =>
    start(async () => {
      const r = await setAutomationStatus(props.id, next);
      if (r.ok) {
        setStatus(next);
        setNotice({ tone: "ok", text: next === "paused" ? "Automação pausada." : "Automação ativada." });
      } else setNotice({ tone: "error", text: r.message ?? "Erro." });
    });

  // Atalhos: Ctrl+S salva, Ctrl+D duplica
  useEffect(() => {
    const h = (e: KeyboardEvent) => {
      if (!(e.ctrlKey || e.metaKey)) return;
      if (e.key === "s") {
        e.preventDefault();
        if (!pending) save();
      }
      if (e.key === "d" && selected) {
        e.preventDefault();
        duplicate(selected);
      }
    };
    window.addEventListener("keydown", h);
    return () => window.removeEventListener("keydown", h);
  });

  const selectedNode = nodes.find((n) => n.id === selected) ?? null;

  return (
    <div className="flex h-[calc(100vh-4rem)] flex-col">
      {/* Barra superior */}
      <div className="flex flex-wrap items-center gap-2 border-b bg-surface px-4 py-2.5">
        <Link href="/automacoes" className="rounded-md p-1.5 text-muted hover:bg-surface-2 hover:text-foreground" aria-label="Voltar para automações">
          <ArrowLeft className="size-4" />
        </Link>
        <Input value={name} onChange={(e) => setName(e.target.value)} maxLength={120} className="h-8 max-w-xs font-medium" aria-label="Nome da automação" />
        <Badge variant={STATUS[status].variant}>{STATUS[status].label}</Badge>
        <Badge variant={testMode ? "warning" : "success"}>{testMode ? "Modo de teste" : "Para todos"}</Badge>
        {published.version && (
          <span className="text-[11px] text-muted">
            v{published.version}
            {unpublished && <span className="text-warning"> · alterações não publicadas</span>}
          </span>
        )}
        <div className="ml-auto flex flex-wrap items-center gap-2">
          {notice && (
            <span role="status" className={cn("text-xs", notice.tone === "ok" ? "text-success" : "text-danger")}>
              {notice.text}
            </span>
          )}
          <Link href={`/automacoes/${props.id}/execucoes`} className="inline-flex h-8 items-center gap-2 rounded-lg px-3 text-xs font-medium text-muted hover:bg-surface-2 hover:text-foreground">
            <History className="size-4" /> Execuções
          </Link>
          {canSimple && (
            <Link
              href={dirty ? "#" : `/automacoes/${props.id}`}
              onClick={(e) => {
                if (dirty) {
                  e.preventDefault();
                  setNotice({ tone: "error", text: "Salve antes de voltar ao modo simples." });
                }
              }}
              className="inline-flex h-8 items-center gap-2 rounded-lg px-3 text-xs font-medium text-muted hover:bg-surface-2 hover:text-foreground"
            >
              <ListChecks className="size-4" /> Modo simples
            </Link>
          )}
          <Button variant="ghost" size="sm" onClick={() => setPanel(panel === "test" ? "issues" : "test")}>
            <FlaskConical /> Testar
          </Button>
          <Button variant="secondary" size="sm" disabled={pending || !dirty} onClick={() => save()}>
            <Save /> {dirty ? "Salvar" : "Salvo"}
          </Button>
          {status === "active" && !unpublished ? (
            <Button variant="secondary" size="sm" disabled={pending} onClick={() => toggleStatus("paused")}>
              <Pause /> Pausar
            </Button>
          ) : status === "paused" && !unpublished ? (
            <Button size="sm" disabled={pending} onClick={() => toggleStatus("active")}>
              <Play /> Ativar
            </Button>
          ) : (
            <Button size="sm" disabled={pending || errorCount > 0} onClick={publish} title={errorCount ? "Corrija os erros para publicar" : undefined}>
              <Rocket /> {published.version ? "Publicar alterações" : "Publicar e ativar"}
            </Button>
          )}
        </div>
      </div>

      <div className="flex min-h-0 flex-1">
        {/* Paleta */}
        <aside className="hidden w-52 shrink-0 overflow-y-auto border-r bg-surface p-3 md:block">
          <p className="mb-2 px-1 text-[11px] font-medium uppercase tracking-wide text-muted">Adicionar bloco</p>
          <div className="space-y-1">
            {PALETTE.map((t) => {
              const { icon: Icon, color } = NODE_ICON[t];
              return (
                <button
                  key={t}
                  onClick={() => addNode(t)}
                  className="flex w-full items-center gap-2 rounded-lg px-2 py-1.5 text-left text-xs transition-colors hover:bg-surface-2"
                  title={NODE_META[t].description}
                >
                  <span className={cn("flex size-6 shrink-0 items-center justify-center rounded-md", color)}>
                    <Icon className="size-3.5" />
                  </span>
                  {NODE_META[t].label}
                </button>
              );
            })}
          </div>
          <p className="mt-4 px-1 text-[11px] leading-relaxed text-muted">
            Arraste das bolinhas de baixo de um bloco até o topo de outro para conectar. Delete exclui; Ctrl+D duplica;
            Ctrl+S salva.
          </p>
        </aside>

        {/* Canvas */}
        <div ref={canvasRef} className="relative min-w-0 flex-1">
          <IssuesContext.Provider value={issuesByNode}>
            <ReactFlow
              nodes={highlight ? nodes.map((n) => (n.id === highlight ? { ...n, selected: true } : n)) : nodes}
              edges={edges}
              nodeTypes={nodeTypes}
              onNodesChange={onNodesChange}
              onEdgesChange={onEdgesChange}
              onConnect={onConnect}
              onNodeClick={(_, n) => {
                setSelected(n.id);
                setPanel("inspector");
              }}
              onPaneClick={() => {
                setSelected(null);
                if (panel === "inspector") setPanel("issues");
              }}
              onNodesDelete={(del) => {
                if (del.some((n) => n.id === selected)) {
                  setSelected(null);
                  setPanel("issues");
                }
              }}
              deleteKeyCode={["Backspace", "Delete"]}
              defaultEdgeOptions={{ type: "smoothstep", style: { strokeWidth: 2 } }}
              colorMode="dark"
              fitView
              fitViewOptions={{ padding: 0.3, maxZoom: 1 }}
              minZoom={0.2}
              proOptions={{ hideAttribution: true }}
            >
              <Background gap={20} />
              <Controls showInteractive={false} />
              <MiniMap pannable zoomable className="!bg-surface" maskColor="rgba(10,12,17,0.7)" />
            </ReactFlow>
          </IssuesContext.Provider>
        </div>

        {/* Painel direito */}
        <aside className="w-80 shrink-0 border-l bg-surface">
          {panel === "inspector" && selectedNode ? (
            <Inspector
              key={selectedNode.id}
              nodeKey={selectedNode.id}
              type={selectedNode.data.type}
              config={selectedNode.data.config}
              issues={issuesByNode.get(selectedNode.id) ?? []}
              accounts={props.accounts}
              onChange={(c, remap) => updateConfig(selectedNode.id, c, remap)}
              onDuplicate={() => duplicate(selectedNode.id)}
              onDelete={() => remove(selectedNode.id)}
              onClose={() => {
                setSelected(null);
                setPanel("issues");
              }}
            />
          ) : panel === "test" ? (
            <TestPanel graph={graph} onClose={() => setPanel("issues")} onHighlight={setHighlight} />
          ) : (
            <div className="flex h-full flex-col">
              <div className="border-b px-4 py-3">
                <p className="text-sm font-semibold">Verificação</p>
                <p className="text-[11px] text-muted">Regras do fluxo e da Meta, conferidas enquanto você edita.</p>
              </div>
              <div className="flex-1 space-y-2 overflow-y-auto p-4">
                {issues.length === 0 ? (
                  <p className="flex items-center gap-2 text-sm text-success">
                    <CircleCheck className="size-4" /> Nenhum problema encontrado.
                  </p>
                ) : (
                  <>
                    <p className="text-xs text-muted">
                      {errorCount} erro(s) · {warningCount} aviso(s){errorCount > 0 && " — erros impedem a publicação."}
                    </p>
                    {issues.map((i, n) => (
                      <button
                        key={n}
                        disabled={!i.nodeKey}
                        onClick={() => {
                          if (!i.nodeKey) return;
                          setSelected(i.nodeKey);
                          setPanel("inspector");
                        }}
                        className={cn(
                          "flex w-full gap-2 rounded-lg border px-3 py-2 text-left text-xs",
                          i.level === "error" ? "border-danger/30 bg-danger/10" : "border-warning/30 bg-warning/10",
                          i.nodeKey && "hover:brightness-125",
                        )}
                      >
                        {i.level === "error" ? <CircleAlert className="size-4 shrink-0 text-danger" /> : <TriangleAlert className="size-4 shrink-0 text-warning" />}
                        <span>
                          {i.nodeKey && (
                            <strong className="block text-foreground">
                              {NODE_META[nodes.find((n) => n.id === i.nodeKey)?.data.type ?? "end"].label}
                            </strong>
                          )}
                          {i.message}
                        </span>
                      </button>
                    ))}
                  </>
                )}
                <p className="pt-2 text-[11px] text-muted">Clique num bloco para configurar.</p>
                <div className="pt-4">
                  <TestModeCard id={props.id} testMode={props.testMode} usernames={props.testUsernames} onChange={setTestMode} />
                </div>
              </div>
            </div>
          )}
        </aside>
      </div>
    </div>
  );
}

export function AutomationEditor(props: EditorProps) {
  return (
    <ReactFlowProvider>
      <EditorInner {...props} />
    </ReactFlowProvider>
  );
}
