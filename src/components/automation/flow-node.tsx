"use client";

import { createContext, memo, useContext } from "react";
import { Handle, Position, type NodeProps, type Node } from "@xyflow/react";
import { CircleAlert, TriangleAlert } from "lucide-react";
import { handlesFor, NODE_META, type NodeType } from "@/lib/automation/types";
import type { Issue } from "@/lib/automation/validate";
import { cn } from "@/lib/utils";
import { NODE_ICON, nodeSummary } from "./node-meta";

export type FlowNodeData = { type: NodeType; config: Record<string, unknown> };
export type EditorNode = Node<FlowNodeData, "flow">;

/** Problemas da validação por bloco, fornecidos pelo editor. */
export const IssuesContext = createContext<Map<string, Issue[]>>(new Map());

function FlowNodeView({ id, data, selected }: NodeProps<EditorNode>) {
  const issues = useContext(IssuesContext).get(id) ?? [];
  const hasError = issues.some((i) => i.level === "error");
  const hasWarning = !hasError && issues.length > 0;
  const { icon: Icon, color } = NODE_ICON[data.type];
  const handles = handlesFor({ type: data.type, config: data.config as never });
  const multi = handles.length > 1;

  return (
    <div
      className={cn(
        "w-60 rounded-xl border bg-surface shadow-lg transition-colors",
        selected && "border-primary ring-2 ring-primary/30",
        hasError && "border-danger ring-2 ring-danger/40",
        hasWarning && !selected && "border-warning/60",
      )}
    >
      {data.type !== "trigger" && <Handle type="target" position={Position.Top} className="!size-3 !border-2 !border-surface !bg-muted" />}

      <div className="flex items-center gap-2 border-b px-3 py-2">
        <span className={cn("flex size-6 items-center justify-center rounded-md", color)}>
          <Icon className="size-3.5" />
        </span>
        <span className="flex-1 truncate text-xs font-semibold">{NODE_META[data.type].label}</span>
        {hasError && <CircleAlert className="size-4 text-danger" aria-label="Com erro" />}
        {hasWarning && <TriangleAlert className="size-4 text-warning" aria-label="Com aviso" />}
      </div>
      <div className="line-clamp-3 whitespace-pre-wrap break-words px-3 py-2 text-xs text-muted">
        {nodeSummary(data.type, data.config)}
      </div>

      {multi && (
        <div className="flex justify-around gap-1 border-t px-1 pb-3 pt-1.5">
          {handles.map((h) => (
            <span key={h.id} className="max-w-20 truncate text-center text-[10px] text-muted" title={h.label ?? ""}>
              {h.label}
            </span>
          ))}
        </div>
      )}
      {handles.map((h, i) => (
        <Handle
          key={h.id}
          id={h.id}
          type="source"
          position={Position.Bottom}
          style={multi ? { left: `${((i + 0.5) / handles.length) * 100}%` } : undefined}
          className={cn(
            "!size-3 !border-2 !border-surface",
            h.id === "no_match" || h.id === "false" || h.id === "no_reply" || h.id === "handoff" ? "!bg-muted" : "!bg-primary",
          )}
        />
      ))}
    </div>
  );
}

export const FlowNodeComponent = memo(FlowNodeView);
