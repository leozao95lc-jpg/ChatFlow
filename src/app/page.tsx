import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { ArrowRight, Check, MessageCircle, MessagesSquare, MousePointerClick, Users, Workflow } from "lucide-react";
import { createClient } from "@/lib/supabase/server";
import { isSupabaseConfigured } from "@/lib/env";
import { PLANS } from "@/lib/plans";

export const metadata: Metadata = {
  title: "ChatFlow · Automação para comentários e Direct no Instagram",
  description: "Responda comentários, envie o link certo no Direct e organize o atendimento da equipe no Instagram.",
};

const plan = PLANS.gratis;

export default async function Home() {
  // Quem já entrou vai direto para o app; visitantes veem a página de apresentação.
  if (isSupabaseConfigured()) {
    const supabase = await createClient();
    const {
      data: { user },
    } = await supabase.auth.getUser();
    if (user) redirect("/dashboard");
  }

  return (
    <div className="min-h-screen overflow-hidden">
      <Header />

      <main>
        {/* Hero */}
        <section className="relative px-4 pb-20 pt-16 sm:pt-24">
          <div
            aria-hidden
            className="pointer-events-none absolute inset-x-0 -top-32 mx-auto h-[32rem] max-w-4xl bg-[radial-gradient(closest-side,rgba(124,108,247,0.28),transparent)]"
          />
          <div className="relative mx-auto grid max-w-6xl items-center gap-14 lg:grid-cols-2">
            <div>
              <p className="mb-5 inline-flex items-center gap-2 rounded-full border bg-surface px-3 py-1 text-xs font-medium text-muted">
                <span className="size-1.5 rounded-full bg-success" /> Conexão oficial pela API da Meta
              </p>
              <h1 className="text-5xl font-extrabold leading-[1.02] tracking-tight sm:text-6xl">
                Transforme comentários em <span className="bg-gradient-to-r from-primary to-accent bg-clip-text text-transparent">conversas</span> no Direct.
              </h1>
              <p className="mt-6 max-w-xl text-lg text-muted">
                O ChatFlow responde comentários, envia o link certo no Direct e organiza o atendimento da sua equipe no Instagram. Tudo em
                automações visuais, sem precisar programar.
              </p>
              <div className="mt-9 flex flex-wrap items-center gap-3">
                <Link
                  href="/cadastro"
                  className="inline-flex h-12 items-center gap-2 rounded-xl bg-primary px-6 text-sm font-semibold text-white shadow-lg shadow-primary/30 transition hover:bg-primary-hover"
                >
                  Criar conta grátis <ArrowRight className="size-4" />
                </Link>
                <a href="#como-funciona" className="inline-flex h-12 items-center rounded-xl border px-6 text-sm font-medium text-foreground transition hover:bg-surface-2">
                  Ver como funciona
                </a>
              </div>
              <p className="mt-4 text-xs text-muted">Sem cartão de crédito. Plano gratuito para começar.</p>
            </div>

            <FlowMockup />
          </div>
        </section>

        {/* Recursos */}
        <section id="recursos" className="border-t px-4 py-20">
          <div className="mx-auto max-w-6xl">
            <SectionTitle eyebrow="Recursos" title="Tudo o que a sua equipe precisa para atender no Instagram" />
            <div className="mt-12 grid gap-5 md:grid-cols-3">
              <Feature icon={MousePointerClick} title="Respostas automáticas" text="Quando alguém comenta a palavra certa, o ChatFlow responde no post e manda o link no Direct." />
              <Feature icon={Workflow} title="Automações visuais" text="Monte o fluxo arrastando blocos: perguntas, botões, condições e esperas. Teste tudo antes de publicar." />
              <Feature icon={MessagesSquare} title="Caixa de entrada única" text="Comentários e conversas do Direct na mesma tela, com histórico de quem respondeu." />
              <Feature icon={Users} title="Equipe com papéis" text="Convide quem atende, defina o que cada pessoa pode fazer e assuma conversas sem perder contexto." />
              <Feature icon={Check} title="Relatórios de verdade" text="Veja quantas pessoas comentaram, quantas clicaram no seu link e qual publicação gera mais resultado." />
              <Feature icon={MessageCircle} title="Regras da Meta respeitadas" text="O ChatFlow só envia o que a plataforma permite, dentro das janelas e limites oficiais." />
            </div>
          </div>
        </section>

        {/* Como funciona */}
        <section id="como-funciona" className="border-t px-4 py-20">
          <div className="mx-auto max-w-6xl">
            <SectionTitle eyebrow="Como funciona" title="Três passos para começar hoje" />
            <ol className="mt-12 grid gap-5 md:grid-cols-3">
              {[
                ["Conecte sua conta", "Entre no ChatFlow e conecte a conta profissional do Instagram em poucos cliques."],
                ["Monte a automação", "Escolha um modelo pronto ou crie do zero. Defina a palavra-chave e a mensagem."],
                ["Publique e acompanhe", "Ative a automação e veja os resultados em tempo real no painel."],
              ].map(([t, d], i) => (
                <li key={t} className="rounded-2xl border bg-surface p-6">
                  <span className="flex size-9 items-center justify-center rounded-lg bg-primary/15 text-sm font-bold text-primary">{i + 1}</span>
                  <h3 className="mt-5 text-lg font-semibold">{t}</h3>
                  <p className="mt-2 text-sm text-muted">{d}</p>
                </li>
              ))}
            </ol>
          </div>
        </section>

        {/* Planos */}
        <section id="planos" className="border-t px-4 py-20">
          <div className="mx-auto max-w-3xl text-center">
            <SectionTitle eyebrow="Planos" title="Comece grátis" subtitle="Um plano completo para testar e usar no dia a dia da sua equipe." />
            <div className="mt-12 rounded-3xl border border-primary/40 bg-gradient-to-b from-primary/15 via-surface to-surface p-8 text-left shadow-2xl shadow-primary/10">
              <div className="flex items-baseline justify-between gap-4">
                <div>
                  <p className="text-sm font-medium text-primary">{plan.name}</p>
                  <p className="mt-1 text-4xl font-extrabold tracking-tight">R$ 0</p>
                </div>
                <Link href="/cadastro" className="inline-flex h-11 items-center rounded-xl bg-primary px-5 text-sm font-semibold text-white transition hover:bg-primary-hover">
                  Criar conta grátis
                </Link>
              </div>
              <p className="mt-4 text-sm text-muted">{plan.description}</p>
              <ul className="mt-6 grid gap-3 sm:grid-cols-2">
                <Perk text={`Até ${plan.limits.contas} contas do Instagram`} />
                <Perk text={`Até ${plan.limits.automacoes} automações`} />
                <Perk text={`Até ${plan.limits.membros} pessoas na equipe`} />
                <Perk text="Caixa de entrada, relatórios e saúde do sistema" />
              </ul>
            </div>
          </div>
        </section>

        {/* CTA final */}
        <section className="px-4 pb-24 pt-4">
          <div className="relative mx-auto max-w-4xl overflow-hidden rounded-3xl border bg-surface p-10 text-center sm:p-14">
            <div aria-hidden className="pointer-events-none absolute inset-0 bg-[radial-gradient(closest-side,rgba(45,212,191,0.18),transparent)]" />
            <h2 className="relative text-3xl font-extrabold tracking-tight sm:text-4xl">Pronto para atender melhor no Instagram?</h2>
            <p className="relative mx-auto mt-4 max-w-xl text-muted">Crie sua conta em um minuto e veja a primeira automação funcionando hoje.</p>
            <Link
              href="/cadastro"
              className="relative mt-8 inline-flex h-12 items-center gap-2 rounded-xl bg-primary px-7 text-sm font-semibold text-white shadow-lg shadow-primary/30 transition hover:bg-primary-hover"
            >
              Criar conta grátis <ArrowRight className="size-4" />
            </Link>
          </div>
        </section>
      </main>

      <footer className="border-t px-4 py-10">
        <div className="mx-auto flex max-w-6xl flex-col items-center justify-between gap-4 text-sm text-muted sm:flex-row">
          <Brand />
          <p>© {new Date().getFullYear()} ChatFlow. Uso profissional no Instagram.</p>
          <div className="flex gap-5">
            <Link href="/login" className="hover:text-foreground">Entrar</Link>
            <Link href="/cadastro" className="hover:text-foreground">Criar conta</Link>
          </div>
        </div>
      </footer>
    </div>
  );
}

function Brand() {
  return (
    <div className="flex items-center gap-2.5">
      <div className="flex size-8 items-center justify-center rounded-lg bg-gradient-to-br from-primary to-accent">
        <MessageCircle className="size-4 text-white" />
      </div>
      <span className="font-bold tracking-tight">ChatFlow</span>
    </div>
  );
}

function Header() {
  const links = [
    ["#recursos", "Recursos"],
    ["#como-funciona", "Como funciona"],
    ["#planos", "Planos"],
  ];
  return (
    <header className="sticky top-0 z-20 border-b bg-background/80 backdrop-blur">
      <div className="mx-auto flex h-16 max-w-6xl items-center justify-between gap-6 px-4">
        <Link href="/" aria-label="ChatFlow">
          <Brand />
        </Link>
        <nav className="hidden items-center gap-7 text-sm font-medium text-muted md:flex">
          {links.map(([href, label]) => (
            <a key={href} href={href} className="transition hover:text-foreground">
              {label}
            </a>
          ))}
        </nav>
        <div className="flex items-center gap-2">
          <Link href="/login" className="inline-flex h-9 items-center rounded-lg px-3 text-sm font-medium text-muted transition hover:text-foreground">
            Entrar
          </Link>
          <Link href="/cadastro" className="inline-flex h-9 items-center rounded-lg bg-primary px-4 text-sm font-semibold text-white transition hover:bg-primary-hover">
            Criar conta grátis
          </Link>
        </div>
      </div>
    </header>
  );
}

function SectionTitle({ eyebrow, title, subtitle }: { eyebrow: string; title: string; subtitle?: string }) {
  return (
    <div className="text-center">
      <p className="text-xs font-semibold uppercase tracking-widest text-accent">{eyebrow}</p>
      <h2 className="mx-auto mt-3 max-w-3xl text-3xl font-extrabold tracking-tight sm:text-4xl">{title}</h2>
      {subtitle && <p className="mx-auto mt-4 max-w-2xl text-muted">{subtitle}</p>}
    </div>
  );
}

function Feature({ icon: Icon, title, text }: { icon: React.ComponentType<{ className?: string }>; title: string; text: string }) {
  return (
    <div className="group rounded-2xl border bg-surface p-6 transition hover:border-primary/40">
      <span className="flex size-10 items-center justify-center rounded-xl bg-surface-2 transition group-hover:bg-primary/15">
        <Icon className="size-5 text-accent group-hover:text-primary" />
      </span>
      <h3 className="mt-5 font-semibold">{title}</h3>
      <p className="mt-2 text-sm text-muted">{text}</p>
    </div>
  );
}

function Perk({ text }: { text: string }) {
  return (
    <li className="flex items-center gap-2.5 text-sm">
      <span className="flex size-5 shrink-0 items-center justify-center rounded-full bg-success/20 text-success">
        <Check className="size-3" />
      </span>
      {text}
    </li>
  );
}

/** Mockup do fluxo, feito com elementos da própria interface (sem imagens). */
function FlowMockup() {
  const step = (label: string, tone: string) => (
    <div className={`rounded-xl border px-4 py-3 text-sm ${tone}`}>{label}</div>
  );
  return (
    <div className="relative">
      <div aria-hidden className="absolute -inset-6 -z-10 rounded-[2rem] bg-gradient-to-br from-primary/20 to-accent/10 blur-2xl" />
      <div className="rounded-3xl border bg-surface/90 p-6 shadow-2xl shadow-black/40">
        <div className="mb-5 flex items-center justify-between">
          <span className="text-xs font-medium text-muted">Automação · Comentário → link no Direct</span>
          <span className="rounded-full bg-success/15 px-2.5 py-0.5 text-[11px] font-semibold text-success">Publicada</span>
        </div>
        <div className="space-y-3">
          {step("Gatilho: comentário com “QUERO”", "border-primary/40 bg-primary/10 text-foreground")}
          <div className="ml-6 h-4 w-px bg-border" />
          {step("Resposta pública: “Te mandei no Direct!”", "bg-surface-2 text-muted")}
          <div className="ml-6 h-4 w-px bg-border" />
          {step("Mensagem no Direct com botão de link", "border-accent/40 bg-accent/10 text-foreground")}
        </div>
        <p className="mt-6 text-[11px] text-muted">Exemplo ilustrativo</p>
        <div className="mt-3 grid grid-cols-3 gap-3 border-t pt-5 text-center">
          <Stat label="Comentários" value="395" />
          <Stat label="Clicaram" value="115" />
          <Stat label="Conversão" value="29%" />
        </div>
      </div>
    </div>
  );
}

function Stat({ label, value }: { label: string; value: string }) {
  return (
    <div>
      <div className="text-xl font-bold tabular-nums">{value}</div>
      <div className="text-[11px] text-muted">{label}</div>
    </div>
  );
}
