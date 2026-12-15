import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { ArrowRight, Check, ChevronDown, MessageCircle, Sparkles } from "lucide-react";
import { createClient } from "@/lib/supabase/server";
import { isSupabaseConfigured } from "@/lib/env";
import { PLANS } from "@/lib/plans";

export const metadata: Metadata = {
  title: "ChatFlow · Automação para comentários e Direct no Instagram",
  description: "Responda comentários, envie o link certo no Direct e organize o atendimento da equipe no Instagram.",
};

const plan = PLANS.gratis;

const WORDS = ["Comentários", "Direct", "Automações", "Equipe", "Relatórios", "Links rastreados", "Caixa única", "Testes antes de publicar"];

export default async function Home() {
  // Quem já entrou vai direto para o app; visitantes veem a apresentação.
  if (isSupabaseConfigured()) {
    const supabase = await createClient();
    const {
      data: { user },
    } = await supabase.auth.getUser();
    if (user) redirect("/dashboard");
  }

  return (
    <div className="min-h-screen overflow-hidden bg-white text-slate-900">
      <Header />

      <main>
        <Hero />
        <Marquee />
        <Features />
        <HowItWorks />
        <Report />
        <Audience />
        <Pricing />
        <Faq />
        <FinalCta />
      </main>

      <Footer />
    </div>
  );
}

/* ---------------------------------------------------------------- layout */

function Header() {
  const links = [
    ["#recursos", "Recursos"],
    ["#como-funciona", "Como funciona"],
    ["#relatorios", "Resultados"],
    ["#planos", "Planos"],
    ["#faq", "Dúvidas"],
  ];
  return (
    <header className="sticky top-0 z-30 border-b border-slate-200/70 bg-white/80 backdrop-blur-lg">
      <div className="mx-auto flex h-16 max-w-6xl items-center justify-between gap-6 px-5">
        <Link href="/" aria-label="ChatFlow">
          <Logo />
        </Link>
        <nav className="hidden items-center gap-1 md:flex">
          {links.map(([href, label]) => (
            <a key={href} href={href} className="rounded-full px-3.5 py-1.5 text-sm font-medium text-slate-600 transition hover:bg-slate-100 hover:text-slate-900">
              {label}
            </a>
          ))}
        </nav>
        <div className="flex items-center gap-2">
          <Link href="/login" className="hidden rounded-full px-4 py-2 text-sm font-medium text-slate-700 transition hover:bg-slate-100 sm:inline-flex">
            Entrar
          </Link>
          <Link href="/cadastro" className="inline-flex items-center gap-1.5 rounded-full bg-slate-900 px-4 py-2 text-sm font-semibold text-white transition hover:bg-slate-700">
            Criar conta grátis
          </Link>
        </div>
      </div>
    </header>
  );
}

function Logo({ dark = false }: { dark?: boolean }) {
  return (
    <div className="flex items-center gap-2.5">
      <div className="flex size-8 items-center justify-center rounded-xl bg-gradient-to-br from-indigo-500 to-teal-400 shadow-md shadow-indigo-500/30">
        <MessageCircle className="size-4 text-white" />
      </div>
      <span className={`text-[15px] font-bold tracking-tight ${dark ? "text-white" : "text-slate-900"}`}>ChatFlow</span>
    </div>
  );
}

function Eyebrow({ children }: { children: React.ReactNode }) {
  return (
    <span className="inline-flex items-center gap-1.5 rounded-full bg-indigo-50 px-3 py-1 text-xs font-semibold text-indigo-600 ring-1 ring-inset ring-indigo-100">
      <Sparkles className="size-3.5" />
      {children}
    </span>
  );
}

function SectionTitle({ eyebrow, title, text }: { eyebrow: string; title: string; text?: string }) {
  return (
    <div className="mx-auto max-w-2xl text-center">
      <Eyebrow>{eyebrow}</Eyebrow>
      <h2 className="mt-5 text-3xl font-extrabold leading-tight tracking-tight sm:text-5xl">{title}</h2>
      {text && <p className="mt-4 text-lg text-slate-500">{text}</p>}
    </div>
  );
}

/* ------------------------------------------------------------------- hero */

function Hero() {
  return (
    <section className="relative px-5 pb-24 pt-16 sm:pt-24">
      {/* formas de fundo: blobs suaves e anéis girando */}
      <div aria-hidden className="pointer-events-none absolute -left-40 top-10 size-[30rem] rounded-full bg-indigo-200/50 blur-3xl" />
      <div aria-hidden className="pointer-events-none absolute -right-32 top-40 size-[26rem] rounded-full bg-teal-200/50 blur-3xl" />
      <div aria-hidden className="pointer-events-none absolute left-1/2 top-24 -z-0 size-[44rem] -translate-x-1/2 animate-spin-slow rounded-full border border-dashed border-indigo-200/70" />

      <div className="relative mx-auto grid max-w-6xl items-center gap-16 lg:grid-cols-[1.05fr_1fr]">
        <div className="animate-rise">
          <Eyebrow>Feito para o Instagram profissional</Eyebrow>
          <h1 className="mt-6 text-5xl font-extrabold leading-[1.02] tracking-tight sm:text-6xl lg:text-7xl">
            Cada comentário{" "}
            <span className="relative inline-block">
              <span className="relative z-10 bg-gradient-to-r from-indigo-600 via-indigo-500 to-teal-500 bg-clip-text text-transparent">vira conversa.</span>
              <svg aria-hidden viewBox="0 0 300 16" className="absolute -bottom-2 left-0 w-full text-teal-300">
                <path d="M2 10 C 60 2, 140 2, 298 8" fill="none" stroke="currentColor" strokeWidth="5" strokeLinecap="round" />
              </svg>
            </span>
          </h1>
          <p className="mt-7 max-w-xl text-lg leading-relaxed text-slate-500">
            O ChatFlow responde quem comenta, envia o link certo no Direct e deixa sua equipe atender tudo em um só lugar. Você monta
            as automações arrastando blocos, sem programar.
          </p>
          <div className="mt-10 flex flex-wrap items-center gap-3">
            <Link
              href="/cadastro"
              className="group inline-flex h-13 items-center gap-2 rounded-full bg-slate-900 px-7 py-3.5 text-sm font-semibold text-white shadow-xl shadow-slate-900/20 transition hover:-translate-y-0.5 hover:bg-slate-800"
            >
              Começar grátis
              <ArrowRight className="size-4 transition group-hover:translate-x-0.5" />
            </Link>
            <a href="#como-funciona" className="inline-flex items-center gap-2 rounded-full px-5 py-3.5 text-sm font-semibold text-slate-700 transition hover:bg-slate-100">
              Ver como funciona
            </a>
          </div>
          <ul className="mt-8 flex flex-wrap gap-x-6 gap-y-2 text-sm text-slate-500">
            <li className="flex items-center gap-1.5"><Check className="size-4 text-teal-500" /> Sem cartão de crédito</li>
            <li className="flex items-center gap-1.5"><Check className="size-4 text-teal-500" /> Entre com Facebook ou e-mail</li>
          </ul>
        </div>

        <HeroIllustration />
      </div>
    </section>
  );
}

/** Celular com conversa animada, feito em SVG e elementos da própria interface. */
function HeroIllustration() {
  return (
    <div className="relative mx-auto h-[34rem] w-full max-w-md animate-rise [animation-delay:150ms]">
      {/* cartão de fundo com forma diferente */}
      <div aria-hidden className="absolute right-0 top-6 h-[24rem] w-[15rem] rotate-6 rounded-[2.5rem] bg-gradient-to-br from-teal-300 to-teal-500 opacity-90 shadow-2xl shadow-teal-500/30" />

      {/* celular */}
      <div className="absolute left-1/2 top-0 w-[17rem] -translate-x-1/2 rounded-[2.6rem] border-[9px] border-slate-900 bg-white p-4 shadow-2xl shadow-slate-900/25">
        <div className="mx-auto mb-4 h-5 w-24 rounded-full bg-slate-900" />
        <div className="flex items-center gap-2.5 border-b border-slate-100 pb-3">
          <div className="size-9 rounded-full bg-gradient-to-br from-pink-400 to-amber-300" />
          <div>
            <p className="text-xs font-bold">@loja.da.ana</p>
            <p className="text-[10px] text-slate-400">Direct · agora</p>
          </div>
        </div>
        <div className="space-y-3 py-4 text-[12px]">
          <Bubble side="left" delay="0s">quero o cupom!</Bubble>
          <Bubble side="right" delay="0.6s">Te mandei no Direct 💬</Bubble>
          <Bubble side="right" delay="1.2s">Toque para ver o cupom →</Bubble>
          <Bubble side="left" delay="1.8s">valeu, chegou! ✨</Bubble>
        </div>
        <div className="mt-2 rounded-xl bg-slate-900 py-2.5 text-center text-[11px] font-semibold text-white">Ver oferta</div>
      </div>

      {/* selos flutuantes */}
      <Badge className="left-0 top-32 animate-float" color="bg-teal-500" label="Link enviado" detail="agora mesmo" />
      <Badge className="right-2 top-56 animate-float-slow" color="bg-indigo-600" label="3 pessoas atendidas" detail="automático" />
      <Badge className="bottom-6 left-6 animate-float" color="bg-amber-400" label="Equipe avisada" detail="conversa assumida" dark />
    </div>
  );
}

function Bubble({ side, children, delay }: { side: "left" | "right"; children: React.ReactNode; delay: string }) {
  const base = side === "right" ? "ml-auto bg-indigo-600 text-white rounded-2xl rounded-br-md" : "mr-auto bg-slate-100 text-slate-800 rounded-2xl rounded-bl-md";
  return (
    <div className={`max-w-[80%] px-3.5 py-2 animate-pop ${base}`} style={{ animationDelay: delay }}>
      {children}
    </div>
  );
}

function Badge({ className, color, label, detail, dark }: { className: string; color: string; label: string; detail: string; dark?: boolean }) {
  return (
    <div className={`absolute flex items-center gap-2.5 rounded-2xl bg-white px-3.5 py-2.5 shadow-xl shadow-slate-900/10 ring-1 ring-slate-100 ${className}`}>
      <span className={`flex size-7 items-center justify-center rounded-full ${color}`}>
        <Check className={`size-3.5 ${dark ? "text-slate-900" : "text-white"}`} />
      </span>
      <div>
        <p className="text-xs font-bold text-slate-900">{label}</p>
        <p className="text-[10px] text-slate-400">{detail}</p>
      </div>
    </div>
  );
}

/* ------------------------------------------------------------------ marquee */

function Marquee() {
  const row = [...WORDS, ...WORDS];
  return (
    <section aria-label="Recursos" className="overflow-hidden border-y border-slate-200 bg-slate-50 py-5">
      <div className="flex w-max animate-marquee gap-10 whitespace-nowrap">
        {row.map((w, i) => (
          <span key={i} className="flex items-center gap-10 text-lg font-bold text-slate-300">
            {w}
            <span className="size-2 rounded-full bg-indigo-300" />
          </span>
        ))}
      </div>
    </section>
  );
}

/* ----------------------------------------------------------------- recursos */

function Features() {
  return (
    <section id="recursos" className="px-5 py-28">
      <div className="mx-auto max-w-6xl">
        <SectionTitle eyebrow="Recursos" title="Um painel para tudo que acontece no seu Instagram" text="Do primeiro comentário até a venda, cada etapa fica organizada e no lugar certo." />

        <div className="mt-16 grid gap-5 lg:grid-cols-3">
          {/* card grande com fluxo animado */}
          <div className="group relative overflow-hidden rounded-[2rem] bg-gradient-to-br from-indigo-600 to-indigo-800 p-8 text-white lg:col-span-2">
            <div aria-hidden className="absolute -right-20 -top-20 size-72 rounded-full bg-white/10 blur-2xl" />
            <div className="relative grid gap-8 md:grid-cols-2 md:items-center">
              <div>
                <h3 className="text-2xl font-bold tracking-tight">Automações visuais</h3>
                <p className="mt-3 text-indigo-100">
                  Gatilho, resposta, pergunta, botões, condição e espera: é só arrastar e conectar. Antes de publicar, você testa o caminho
                  inteiro sem enviar nada.
                </p>
              </div>
              <FlowDiagram />
            </div>
          </div>

          {/* card com forma de pílula e ícone circular */}
          <div className="rounded-[2rem] bg-amber-50 p-8 ring-1 ring-amber-100">
            <div className="flex size-14 items-center justify-center rounded-full bg-amber-400 text-slate-900 shadow-lg shadow-amber-400/40">
              <Svg.Inbox />
            </div>
            <h3 className="mt-6 text-xl font-bold">Caixa de entrada única</h3>
            <p className="mt-2 text-slate-600">Comentários e conversas do Direct na mesma tela, com quem respondeu e o histórico completo.</p>
          </div>

          <div className="rounded-[2rem] bg-teal-50 p-8 ring-1 ring-teal-100">
            <div className="flex size-14 items-center justify-center rounded-[1.25rem] bg-teal-500 text-white shadow-lg shadow-teal-500/40">
              <Svg.Team />
            </div>
            <h3 className="mt-6 text-xl font-bold">Equipe com papéis</h3>
            <p className="mt-2 text-slate-600">Convide quem atende, defina o que cada pessoa pode fazer e assuma uma conversa sem perder o contexto.</p>
          </div>

          <div className="rounded-[2rem] bg-pink-50 p-8 ring-1 ring-pink-100 lg:col-span-2">
            <div className="grid gap-6 md:grid-cols-[auto_1fr] md:items-center">
              <div className="flex size-14 items-center justify-center rounded-[50%_50%_50%_12%] bg-pink-500 text-white shadow-lg shadow-pink-500/30">
                <Svg.Link />
              </div>
              <div>
                <h3 className="text-xl font-bold">Links que contam cliques</h3>
                <p className="mt-2 text-slate-600">
                  Cada envio ganha um link próprio. Você sabe quem clicou e de qual publicação veio, sem adivinhar.
                </p>
              </div>
            </div>
          </div>

          <div className="rounded-[2rem] bg-slate-900 p-8 text-white">
            <div className="flex size-14 items-center justify-center rounded-2xl bg-white/10 ring-1 ring-white/15">
              <Svg.Shield />
            </div>
            <h3 className="mt-6 text-xl font-bold">Dentro das regras da Meta</h3>
            <p className="mt-2 text-slate-300">Conexão oficial pela API. Respostas e mensagens respeitam as janelas e limites da plataforma.</p>
          </div>
        </div>
      </div>
    </section>
  );
}

/** Diagrama animado: nós ligados por uma linha tracejada que anda. */
function FlowDiagram() {
  const node = (label: string, cls: string) => (
    <div className={`rounded-xl px-3 py-2 text-xs font-semibold shadow-lg ${cls}`}>{label}</div>
  );
  return (
    <div className="relative flex flex-col items-start gap-3">
      {node("Comentário: QUERO", "bg-white text-indigo-700")}
      <svg aria-hidden viewBox="0 0 10 28" className="ml-5 h-7 w-2.5 overflow-visible text-white/70">
        <line x1="5" y1="0" x2="5" y2="28" stroke="currentColor" strokeWidth="2" className="animate-dash" />
      </svg>
      {node("Responder no post", "bg-indigo-500/60 text-white ring-1 ring-white/30")}
      <svg aria-hidden viewBox="0 0 10 28" className="ml-5 h-7 w-2.5 overflow-visible text-white/70">
        <line x1="5" y1="0" x2="5" y2="28" stroke="currentColor" strokeWidth="2" className="animate-dash" />
      </svg>
      {node("Enviar link no Direct", "bg-teal-400 text-slate-900")}
    </div>
  );
}

/* -------------------------------------------------------------- como funciona */

function HowItWorks() {
  const steps = [
    { n: "01", t: "Conecte sua conta", d: "Entre e conecte a conta profissional do Instagram em poucos cliques, com a autorização da Meta.", color: "from-indigo-500 to-indigo-600" },
    { n: "02", t: "Monte a automação", d: "Escolha um modelo pronto ou comece do zero. Defina a palavra-chave e as mensagens.", color: "from-teal-400 to-teal-600" },
    { n: "03", t: "Publique e acompanhe", d: "Ative o fluxo e veja pedidos, envios e cliques chegando no painel em tempo real.", color: "from-amber-400 to-orange-500" },
  ];
  return (
    <section id="como-funciona" className="bg-slate-50 px-5 py-28">
      <div className="mx-auto max-w-6xl">
        <SectionTitle eyebrow="Como funciona" title="Três passos. Sem programar." />
        <div className="relative mt-20 grid gap-10 md:grid-cols-3">
          <div aria-hidden className="absolute left-[16%] right-[16%] top-8 hidden border-t-2 border-dashed border-indigo-200 md:block" />
          {steps.map((s) => (
            <div key={s.n} className="relative text-center">
              <div className={`mx-auto flex size-16 items-center justify-center rounded-full bg-gradient-to-br ${s.color} text-lg font-extrabold text-white shadow-xl shadow-slate-900/10`}>
                {s.n}
              </div>
              <h3 className="mt-6 text-xl font-bold">{s.t}</h3>
              <p className="mx-auto mt-2 max-w-xs text-slate-500">{s.d}</p>
            </div>
          ))}
        </div>
      </div>
    </section>
  );
}

/* ---------------------------------------------------------------- relatórios */

function Report() {
  const bars = [38, 56, 44, 72, 61, 88, 79];
  return (
    <section id="relatorios" className="px-5 py-28">
      <div className="mx-auto grid max-w-6xl items-center gap-16 lg:grid-cols-2">
        <div>
          <Eyebrow>Resultados</Eyebrow>
          <h2 className="mt-5 text-3xl font-extrabold leading-tight tracking-tight sm:text-5xl">Saiba o que realmente funciona.</h2>
          <p className="mt-5 text-lg text-slate-500">
            O funil vai do comentário até o clique no link. Veja quais publicações geram mais pedidos e quais automações mais convertem.
          </p>
          <ul className="mt-8 space-y-4">
            {["Funil completo, do comentário ao clique", "Ranking por publicação e por automação", "Períodos de 7, 30 e 90 dias"].map((t) => (
              <li key={t} className="flex items-center gap-3 font-medium text-slate-700">
                <span className="flex size-6 items-center justify-center rounded-full bg-teal-100 text-teal-600">
                  <Check className="size-3.5" />
                </span>
                {t}
              </li>
            ))}
          </ul>
        </div>

        <div className="relative">
          <div aria-hidden className="absolute -inset-4 -z-10 rounded-[3rem] bg-gradient-to-br from-indigo-100 via-white to-teal-100" />
          <div className="rounded-[2.25rem] bg-white p-7 shadow-2xl shadow-slate-900/10 ring-1 ring-slate-100">
            <div className="flex items-center justify-between">
              <p className="text-sm font-semibold text-slate-500">Pessoas que clicaram · 7 dias</p>
              <span className="rounded-full bg-teal-50 px-2.5 py-1 text-xs font-bold text-teal-600">Crescendo</span>
            </div>
            <div className="mt-8 flex h-48 items-end gap-3">
              {bars.map((h, i) => (
                <div key={i} className="flex-1 animate-rise rounded-t-2xl bg-gradient-to-t from-indigo-500 to-teal-300" style={{ height: `${h}%`, animationDelay: `${i * 80}ms` }} />
              ))}
            </div>
            <div className="mt-5 grid grid-cols-3 gap-3 border-t pt-5">
              <div><p className="text-2xl font-extrabold">Comentários</p><p className="text-xs text-slate-400">o início do funil</p></div>
              <div><p className="text-2xl font-extrabold">Pedidos</p><p className="text-xs text-slate-400">com a palavra-chave</p></div>
              <div><p className="text-2xl font-extrabold">Cliques</p><p className="text-xs text-slate-400">no link enviado</p></div>
            </div>
          </div>
          <div className="absolute -bottom-6 -left-6 flex size-24 animate-float items-center justify-center rounded-full bg-amber-300 text-center text-xs font-extrabold leading-tight text-slate-900 shadow-xl shadow-amber-300/40">
            dados
            <br />
            reais
          </div>
        </div>
      </div>
    </section>
  );
}

/* ----------------------------------------------------------------- público */

function Audience() {
  const items = [
    { t: "Criadores de conteúdo", d: "Transforme o público do post em lista de contatos e clientes.", c: "bg-indigo-50 text-indigo-700", r: "rounded-[2rem_0.75rem_2rem_0.75rem]" },
    { t: "Lojas e pequenos negócios", d: "Envie catálogo, cupom ou orçamento no Direct logo após o comentário.", c: "bg-teal-50 text-teal-700", r: "rounded-[0.75rem_2rem_0.75rem_2rem]" },
    { t: "Equipes de atendimento", d: "Divida as conversas, assuma quando precisar e deixe o histórico à vista.", c: "bg-amber-50 text-amber-700", r: "rounded-[2rem_2rem_0.75rem_0.75rem]" },
  ];
  return (
    <section className="bg-slate-50 px-5 py-28">
      <div className="mx-auto max-w-6xl">
        <SectionTitle eyebrow="Para quem é" title="Feito para quem vive do Instagram" />
        <div className="mt-16 grid gap-6 md:grid-cols-3">
          {items.map((i) => (
            <div key={i.t} className={`${i.r} bg-white p-8 shadow-sm ring-1 ring-slate-200 transition hover:-translate-y-1 hover:shadow-xl`}>
              <span className={`inline-flex rounded-full px-3 py-1 text-xs font-bold ${i.c}`}>{i.t}</span>
              <p className="mt-5 text-lg font-semibold leading-snug text-slate-800">{i.d}</p>
            </div>
          ))}
        </div>
      </div>
    </section>
  );
}

/* ----------------------------------------------------------------- planos */

function Pricing() {
  return (
    <section id="planos" className="px-5 py-28">
      <div className="mx-auto max-w-5xl">
        <SectionTitle eyebrow="Planos" title="Comece sem pagar nada" text="O plano gratuito tem tudo o que você precisa para testar e usar no dia a dia." />
        <div className="relative mt-16 overflow-hidden rounded-[2.5rem] bg-slate-900 p-8 text-white shadow-2xl shadow-indigo-900/20 sm:p-12">
          <div aria-hidden className="absolute -right-24 -top-24 size-80 rounded-full bg-indigo-500/30 blur-3xl" />
          <div aria-hidden className="absolute -bottom-24 -left-16 size-72 rounded-full bg-teal-400/20 blur-3xl" />
          <div className="relative grid gap-10 md:grid-cols-[1fr_auto] md:items-center">
            <div>
              <p className="text-sm font-semibold text-teal-300">{plan.name}</p>
              <p className="mt-2 text-6xl font-extrabold tracking-tight">R$ 0</p>
              <p className="mt-4 max-w-md text-slate-300">{plan.description}</p>
              <ul className="mt-8 grid gap-3 sm:grid-cols-2">
                <Perk text={`Até ${plan.limits.contas} contas do Instagram`} />
                <Perk text={`Até ${plan.limits.automacoes} automações`} />
                <Perk text={`Até ${plan.limits.membros} pessoas na equipe`} />
                <Perk text="Caixa de entrada, relatórios e saúde do sistema" />
              </ul>
            </div>
            <Link href="/cadastro" className="inline-flex justify-center rounded-full bg-white px-8 py-4 text-sm font-bold text-slate-900 shadow-xl transition hover:-translate-y-0.5">
              Criar conta grátis
            </Link>
          </div>
        </div>
      </div>
    </section>
  );
}

function Perk({ text }: { text: string }) {
  return (
    <li className="flex items-center gap-2.5 text-sm">
      <span className="flex size-5 shrink-0 items-center justify-center rounded-full bg-teal-400/20 text-teal-300">
        <Check className="size-3" />
      </span>
      {text}
    </li>
  );
}

/* ------------------------------------------------------------------- faq */

function Faq() {
  const items = [
    ["Preciso pagar para começar?", "Não. O plano gratuito tem limites de contas, automações e pessoas na equipe, e você pode usá-lo sem cartão de crédito."],
    ["Como conecto minha conta do Instagram?", "Pela tela Conexão Instagram, com a autorização da Meta. O ChatFlow nunca pede nem guarda a sua senha do Instagram."],
    ["Posso testar antes de publicar?", "Sim. Cada automação tem um modo de teste que simula o caminho da pessoa, sem enviar nenhuma mensagem de verdade."],
    ["Minha equipe pode atender junto?", "Pode. Você convida pessoas com o papel certo, e quem atende pode assumir uma conversa e devolvê-la depois."],
  ];
  return (
    <section id="faq" className="bg-slate-50 px-5 py-28">
      <div className="mx-auto max-w-3xl">
        <SectionTitle eyebrow="Dúvidas" title="Perguntas frequentes" />
        <div className="mt-12 space-y-3">
          {items.map(([q, a]) => (
            <details key={q} className="group rounded-2xl bg-white p-6 shadow-sm ring-1 ring-slate-200 open:shadow-md">
              <summary className="flex cursor-pointer list-none items-center justify-between gap-4 font-semibold text-slate-900">
                {q}
                <ChevronDown className="size-5 shrink-0 text-slate-400 transition group-open:rotate-180" />
              </summary>
              <p className="mt-4 text-slate-500">{a}</p>
            </details>
          ))}
        </div>
      </div>
    </section>
  );
}

/* --------------------------------------------------------------- CTA final */

function FinalCta() {
  return (
    <section className="px-5 py-28">
      <div className="relative mx-auto max-w-5xl overflow-hidden rounded-[3rem] bg-gradient-to-br from-indigo-600 via-indigo-600 to-teal-500 px-8 py-20 text-center text-white">
        <div aria-hidden className="absolute left-10 top-10 size-20 animate-float rounded-3xl bg-white/15" />
        <div aria-hidden className="absolute bottom-12 right-14 size-14 animate-float-slow rounded-full bg-amber-300/60" />
        <div aria-hidden className="absolute -left-10 bottom-0 size-40 rounded-full bg-white/10" />
        <h2 className="relative text-4xl font-extrabold tracking-tight sm:text-5xl">Seus próximos clientes estão comentando agora.</h2>
        <p className="relative mx-auto mt-5 max-w-xl text-lg text-indigo-100">Crie sua conta em um minuto e deixe a primeira automação no ar hoje.</p>
        <div className="relative mt-10 flex flex-wrap justify-center gap-3">
          <Link href="/cadastro" className="inline-flex items-center gap-2 rounded-full bg-white px-8 py-4 text-sm font-bold text-slate-900 shadow-xl transition hover:-translate-y-0.5">
            Criar conta grátis <ArrowRight className="size-4" />
          </Link>
          <Link href="/login" className="inline-flex items-center rounded-full px-6 py-4 text-sm font-semibold text-white ring-1 ring-white/40 transition hover:bg-white/10">
            Já tenho conta
          </Link>
        </div>
      </div>
    </section>
  );
}

function Footer() {
  return (
    <footer className="border-t border-slate-200 px-5 py-12">
      <div className="mx-auto flex max-w-6xl flex-col items-center justify-between gap-6 text-sm text-slate-500 md:flex-row">
        <Logo />
        <p>© {new Date().getFullYear()} ChatFlow. Uso profissional no Instagram.</p>
        <div className="flex gap-6">
          <Link href="/login" className="hover:text-slate-900">Entrar</Link>
          <Link href="/cadastro" className="hover:text-slate-900">Criar conta</Link>
          <a href="#faq" className="hover:text-slate-900">Dúvidas</a>
        </div>
      </div>
    </footer>
  );
}

/* ------------------------------------------------------ ícones em SVG */

/** Ícones próprios em SVG (traços simples), sem depender de biblioteca de marcas. */
const Svg = {
  Inbox: () => (
    <svg viewBox="0 0 24 24" className="size-6" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
      <path d="M22 12h-6l-2 3h-4l-2-3H2" />
      <path d="M5.45 5.11 2 12v6a2 2 0 0 0 2 2h16a2 2 0 0 0 2-2v-6l-3.45-6.89A2 2 0 0 0 16.76 4H7.24a2 2 0 0 0-1.79 1.11z" />
    </svg>
  ),
  Team: () => (
    <svg viewBox="0 0 24 24" className="size-6" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden>
      <circle cx="9" cy="8" r="3.5" />
      <path d="M2.5 20c.6-3.2 3.2-5 6.5-5s5.9 1.8 6.5 5" />
      <circle cx="17" cy="9" r="2.5" />
      <path d="M16 14.2c2.6.2 4.6 1.8 5 4.8" />
    </svg>
  ),
  Link: () => (
    <svg viewBox="0 0 24 24" className="size-6" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden>
      <path d="M10 13a5 5 0 0 0 7.5.5l3-3a5 5 0 0 0-7-7l-1.7 1.7" />
      <path d="M14 11a5 5 0 0 0-7.5-.5l-3 3a5 5 0 0 0 7 7l1.7-1.7" />
    </svg>
  ),
  Shield: () => (
    <svg viewBox="0 0 24 24" className="size-6" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
      <path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z" />
      <path d="m9 12 2 2 4-4" />
    </svg>
  ),
};
