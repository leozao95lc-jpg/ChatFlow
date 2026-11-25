import {
  ChartColumn,
  HeartPulse,
  Inbox,
  LayoutDashboard,
  Link2,
  Settings,
  Users,
  Workflow,
  type LucideIcon,
} from "lucide-react";

export type NavItem = { href: string; label: string; icon: LucideIcon };

/** Fonte única do menu lateral. A ordem segue a especificação do projeto. */
export const NAV_ITEMS: NavItem[] = [
  { href: "/dashboard", label: "Dashboard", icon: LayoutDashboard },
  { href: "/automacoes", label: "Automações", icon: Workflow },
  { href: "/caixa-de-entrada", label: "Caixa de entrada", icon: Inbox },
  { href: "/contatos", label: "Contatos / CRM", icon: Users },
  { href: "/relatorios", label: "Relatórios", icon: ChartColumn },
  { href: "/conexao-instagram", label: "Conexão Instagram", icon: Link2 },
  { href: "/saude", label: "Saúde do sistema", icon: HeartPulse },
  { href: "/configuracoes", label: "Configurações", icon: Settings },
];
