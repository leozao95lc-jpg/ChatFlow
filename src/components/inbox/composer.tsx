"use client";

import { useActionState, useEffect, useRef, useState } from "react";
import { Clock, Lock, Send } from "lucide-react";
import { sendReply, type ActionResult } from "@/app/(app)/caixa-de-entrada/actions";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/input";
import { formatRemaining, replyWindow } from "@/lib/messaging-window";
import { MAX_MESSAGE_LENGTH } from "@/lib/meta/send";
import { cn } from "@/lib/utils";

export function Composer({
  conversationId,
  lastInboundAt,
  accountActive,
}: {
  conversationId: string;
  lastInboundAt: string | null;
  accountActive: boolean;
}) {
  const [state, action, pending] = useActionState<ActionResult, FormData>(sendReply.bind(null, conversationId), {
    ok: false,
    message: null,
  });
  const [text, setText] = useState("");
  const formRef = useRef<HTMLFormElement>(null);

  // A janela é recalculada a cada minuto para fechar sozinha na tela.
  const [now, setNow] = useState(() => new Date());
  useEffect(() => {
    const t = setInterval(() => setNow(new Date()), 60_000);
    return () => clearInterval(t);
  }, []);
  useEffect(() => {
    if (state.ok) setText("");
  }, [state]);

  const w = replyWindow(lastInboundAt, now);
  const blocked = !w.open || !accountActive;

  return (
    <form ref={formRef} action={action} className="border-t p-3">
      <div className="mb-2 flex items-center gap-1.5 text-[11px]">
        {!accountActive ? (
          <span className="flex items-center gap-1 text-danger">
            <Lock className="size-3" /> Conta do Instagram precisa ser reconectada.
          </span>
        ) : w.open ? (
          <span className={cn("flex items-center gap-1", w.remainingMs < 2 * 3600_000 ? "text-warning" : "text-muted")}>
            <Clock className="size-3" /> Janela de resposta fecha em {formatRemaining(w.remainingMs)}
          </span>
        ) : (
          <span className="flex items-center gap-1 text-muted">
            <Lock className="size-3" />
            {w.reason === "never"
              ? "O contato ainda não escreveu no Direct: a Meta não permite iniciar a conversa."
              : "Janela de 24 h encerrada. É possível responder quando o contato escrever de novo."}
          </span>
        )}
      </div>
      <div className="flex items-end gap-2">
        <Textarea
          name="text"
          value={text}
          onChange={(e) => setText(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter" && !e.shiftKey && !blocked && text.trim()) {
              e.preventDefault();
              formRef.current?.requestSubmit();
            }
          }}
          placeholder={blocked ? "Envio indisponível" : "Escreva uma resposta (Enter envia, Shift+Enter quebra linha)"}
          maxLength={MAX_MESSAGE_LENGTH}
          disabled={blocked || pending}
          className="min-h-11 resize-none"
          rows={2}
        />
        <Button type="submit" size="icon" disabled={blocked || pending || !text.trim()} aria-label="Enviar">
          <Send />
        </Button>
      </div>
      <div className="mt-1 flex justify-between text-[11px]">
        <span role="status" className={state.ok ? "text-success" : "text-danger"}>
          {pending ? <span className="text-muted">Enviando…</span> : state.message}
        </span>
        <span className="text-muted tabular-nums">
          {text.length}/{MAX_MESSAGE_LENGTH}
        </span>
      </div>
    </form>
  );
}
