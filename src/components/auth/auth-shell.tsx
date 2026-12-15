import type { ReactNode } from "react";
import { MessageCircle, MessagesSquare, Users, Workflow, type LucideIcon } from "lucide-react";

const BENEFITS: { icon: LucideIcon; title: string; text: string }[] = [
  { icon: Workflow, title: "Automações visuais", text: "Monte o fluxo arrastando blocos. Teste antes de publicar, sem enviar nada." },
  { icon: MessagesSquare, title: "Comentários e Direct juntos", text: "Tudo que chega no Instagram aparece numa caixa de entrada só." },
  { icon: Users, title: "Equipe com papéis", text: "Convide quem atende, defina o que cada um pode fazer e acompanhe o histórico." },
];

function Brand() {
  return (
    <div className="flex items-center gap-2.5">
      <div className="flex size-9 items-center justify-center rounded-lg bg-gradient-to-br from-primary to-accent shadow-lg shadow-primary/25">
        <MessageCircle className="size-5 text-white" />
      </div>
      <span className="text-lg font-semibold tracking-tight">ChatFlow</span>
    </div>
  );
}

/**
 * Moldura das telas de entrada (login e cadastro): painel de apresentação no
 * computador, cartão do formulário centralizado e um brilho de fundo.
 */
export function AuthShell({
  title,
  subtitle,
  footer,
  children,
}: {
  title: string;
  subtitle: string;
  footer: ReactNode;
  children: ReactNode;
}) {
  return (
    <main className="relative flex min-h-screen items-center justify-center overflow-hidden px-4 py-10">
      <div
        aria-hidden
        className="pointer-events-none absolute inset-x-0 -top-40 h-96 bg-[radial-gradient(closest-side,rgba(124,108,247,0.22),transparent)]"
      />
      <div className="relative grid w-full max-w-5xl items-center gap-12 lg:grid-cols-2">
        <aside className="hidden lg:block">
          <Brand />
          <h2 className="mt-10 text-3xl font-semibold leading-tight tracking-tight">
            Atenda cada comentário e cada conversa, sem deixar ninguém para trás.
          </h2>
          <ul className="mt-8 space-y-5">
            {BENEFITS.map(({ icon: Icon, title: t, text }) => (
              <li key={t} className="flex gap-3.5">
                <span className="mt-0.5 flex size-8 shrink-0 items-center justify-center rounded-lg bg-primary/15">
                  <Icon className="size-4 text-primary" />
                </span>
                <div>
                  <p className="text-sm font-medium">{t}</p>
                  <p className="mt-0.5 text-sm text-muted">{text}</p>
                </div>
              </li>
            ))}
          </ul>
        </aside>

        <div className="mx-auto w-full max-w-sm animate-fade-in">
          <div className="mb-8 flex justify-center lg:hidden">
            <Brand />
          </div>
          <div className="rounded-2xl border bg-surface/90 p-6 shadow-2xl shadow-black/40 backdrop-blur">
            <h1 className="text-lg font-semibold tracking-tight">{title}</h1>
            <p className="mb-6 mt-1 text-sm text-muted">{subtitle}</p>
            {children}
          </div>
          <div className="mt-5 text-center text-sm text-muted">{footer}</div>
        </div>
      </div>
    </main>
  );
}
