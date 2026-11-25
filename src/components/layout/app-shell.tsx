"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { AtSign, LogOut, Menu, MessageCircle, X } from "lucide-react";
import { NAV_ITEMS } from "@/lib/nav";
import { signOut } from "@/app/login/actions";
import { cn } from "@/lib/utils";
import { Button } from "@/components/ui/button";

type ShellProps = {
  user: { name: string | null; email: string };
  workspaceName: string;
  accounts: { username: string | null; status: string }[];
};

function SidebarContent({ pathname, user, workspaceName, accounts }: ShellProps & { pathname: string }) {
  return (
    <div className="flex h-full flex-col">
      <div className="flex h-16 items-center gap-2.5 border-b px-5">
        <div className="flex size-8 items-center justify-center rounded-lg bg-gradient-to-br from-primary to-accent">
          <MessageCircle className="size-4 text-white" />
        </div>
        <span className="text-base font-semibold tracking-tight">ChatFlow</span>
      </div>

      <nav className="flex-1 space-y-1 overflow-y-auto p-3" aria-label="Menu principal">
        {NAV_ITEMS.map(({ href, label, icon: Icon }) => {
          const active = pathname === href || pathname.startsWith(`${href}/`);
          return (
            <Link
              key={href}
              href={href}
              aria-current={active ? "page" : undefined}
              className={cn(
                "flex items-center gap-3 rounded-lg px-3 py-2 text-sm transition-colors",
                active
                  ? "bg-primary/15 font-medium text-foreground"
                  : "text-muted hover:bg-surface-2 hover:text-foreground",
              )}
            >
              <Icon className={cn("size-4", active && "text-primary")} />
              {label}
            </Link>
          );
        })}
      </nav>

      <div className="space-y-3 border-t p-4">
        <Link href="/conexao-instagram" className="block rounded-lg border bg-surface-2 p-3 transition-colors hover:bg-surface-3">
          {accounts.length === 0 ? (
            <>
              <p className="text-xs font-medium">Nenhuma conta conectada</p>
              <p className="mt-0.5 text-[11px] text-muted">Ver como conectar</p>
            </>
          ) : (
            <ul className="space-y-1.5">
              {accounts.map((a) => (
                <li key={a.username ?? a.status} className="flex items-center gap-2 text-xs">
                  <AtSign className="size-3.5 text-primary" />
                  <span className="truncate">@{a.username ?? "conta"}</span>
                  <span
                    className={cn(
                      "ml-auto size-2 shrink-0 rounded-full",
                      a.status === "active" ? "bg-success" : a.status === "error" ? "bg-danger" : "bg-muted",
                    )}
                    title={a.status === "active" ? "Ativa" : a.status === "error" ? "Com erro" : "Revogada"}
                  />
                </li>
              ))}
            </ul>
          )}
        </Link>
        <div className="flex items-center gap-2">
          <div className="min-w-0 flex-1">
            <p className="truncate text-xs font-medium">{user.name ?? user.email}</p>
            <p className="truncate text-[11px] text-muted">{workspaceName}</p>
          </div>
          <form action={signOut}>
            <Button variant="ghost" size="icon" type="submit" aria-label="Sair" title="Sair">
              <LogOut />
            </Button>
          </form>
        </div>
      </div>
    </div>
  );
}

export function AppShell({ children, ...shell }: ShellProps & { children: React.ReactNode }) {
  const pathname = usePathname();
  const [open, setOpen] = useState(false);

  // Fecha o menu móvel ao trocar de página.
  useEffect(() => setOpen(false), [pathname]);

  const current = NAV_ITEMS.find((i) => pathname === i.href || pathname.startsWith(`${i.href}/`));

  return (
    <div className="min-h-screen">
      {/* Sidebar fixa (desktop) */}
      <aside className="fixed inset-y-0 left-0 z-30 hidden w-64 border-r bg-surface lg:block">
        <SidebarContent pathname={pathname} {...shell} />
      </aside>

      {/* Sidebar em gaveta (mobile) */}
      {open && (
        <div className="fixed inset-0 z-40 lg:hidden">
          <div className="absolute inset-0 bg-black/60" onClick={() => setOpen(false)} />
          <aside className="absolute inset-y-0 left-0 w-64 border-r bg-surface animate-fade-in">
            <SidebarContent pathname={pathname} {...shell} />
          </aside>
        </div>
      )}

      <div className="lg:pl-64">
        <header className="sticky top-0 z-20 flex h-16 items-center gap-3 border-b bg-background/85 px-4 backdrop-blur lg:px-8">
          <Button
            variant="ghost"
            size="icon"
            className="lg:hidden"
            onClick={() => setOpen((v) => !v)}
            aria-label={open ? "Fechar menu" : "Abrir menu"}
          >
            {open ? <X /> : <Menu />}
          </Button>
          <span className="text-sm font-medium">{current?.label ?? "ChatFlow"}</span>
        </header>

        <main key={pathname} className="animate-fade-in p-4 lg:p-8">
          {children}
        </main>
      </div>
    </div>
  );
}
