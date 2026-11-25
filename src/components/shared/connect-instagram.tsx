"use client";

import { useState, useTransition } from "react";
import { CircleCheck, KeyRound, Plug, TriangleAlert } from "lucide-react";
import { connectAccountAction, type ConnectState } from "@/app/(app)/conexao-instagram/actions";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/input";

/** Conectar/reconectar: cola o token do painel da Meta; o ChatFlow faz o resto. */
export function ConnectInstagram({ hasAccount }: { hasAccount: boolean }) {
  const [open, setOpen] = useState(!hasAccount);
  const [token, setToken] = useState("");
  const [state, setState] = useState<ConnectState>({ status: "idle" });
  const [pending, start] = useTransition();

  const submit = (igId?: string) =>
    start(async () => {
      const r = await connectAccountAction(token, igId);
      setState(r);
      if (r.status === "done") setToken(""); // não deixa o token na tela
    });

  if (state.status === "done") {
    return (
      <div className="space-y-2 rounded-lg border border-success/30 bg-success/5 p-3 text-sm">
        <p className="flex items-center gap-1.5 font-medium">
          <CircleCheck className="size-4 text-success" /> {state.message}
        </p>
        {state.warning && (
          <p className="flex items-start gap-1.5 text-xs text-warning">
            <TriangleAlert className="mt-0.5 size-3.5 shrink-0" /> {state.warning}
          </p>
        )}
        <Button size="sm" variant="secondary" onClick={() => { setState({ status: "idle" }); setOpen(false); }}>
          Fechar
        </Button>
      </div>
    );
  }

  if (!open) {
    return (
      <Button size="sm" variant="secondary" onClick={() => setOpen(true)}>
        <KeyRound /> {hasAccount ? "Trocar token / conectar outra conta" : "Conectar conta"}
      </Button>
    );
  }

  return (
    <div className="space-y-3 rounded-lg border p-3 text-sm">
      <ol className="list-decimal space-y-1 pl-5 text-xs text-muted">
        <li>
          Em <strong className="text-foreground">developers.facebook.com</strong> → seu app → caso de uso{" "}
          <strong className="text-foreground">Gerenciar mensagens e conteúdo no Instagram</strong> → Configuração da API.
        </li>
        <li>
          Em <strong className="text-foreground">Gerar tokens de acesso</strong>, adicione a conta (se ainda não estiver) e clique em{" "}
          <strong className="text-foreground">Gerar token</strong>.
        </li>
        <li>Copie o token inteiro e cole abaixo. Ele fica guardado criptografado e não aparece de novo.</li>
      </ol>
      <Textarea
        value={token}
        onChange={(e) => setToken(e.target.value)}
        rows={3}
        spellCheck={false}
        autoComplete="off"
        placeholder="Cole aqui o token gerado no painel da Meta"
        className="font-mono text-xs [-webkit-text-security:disc]"
        aria-label="Token da Meta"
      />

      {state.status === "choose" && (
        <div className="space-y-1.5">
          <p className="text-xs font-medium">Este token tem mais de uma conta. Qual conectar?</p>
          {state.accounts.map((a) => (
            <Button key={a.id} size="sm" variant="secondary" disabled={pending} onClick={() => submit(a.id)}>
              @{a.username ?? a.id}
            </Button>
          ))}
        </div>
      )}
      {state.status === "error" && <p className="text-xs text-danger">{state.message}</p>}

      <div className="flex gap-2">
        <Button size="sm" disabled={pending || token.trim().length < 50 || state.status === "choose"} onClick={() => submit()}>
          <Plug /> {pending ? "Verificando com a Meta…" : "Verificar e conectar"}
        </Button>
        {hasAccount && (
          <Button size="sm" variant="ghost" disabled={pending} onClick={() => { setOpen(false); setToken(""); setState({ status: "idle" }); }}>
            Cancelar
          </Button>
        )}
      </div>
      <p className="text-[11px] text-muted">
        Depois de conectar, no celular da conta: Configurações → Mensagens → Controles de mensagens → ligue{" "}
        <strong>Permitir acesso às mensagens</strong>.
      </p>
    </div>
  );
}
