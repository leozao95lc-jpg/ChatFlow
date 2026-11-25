import { AppShell } from "@/components/layout/app-shell";
import { getContext } from "@/lib/workspace";

export default async function AppLayout({ children }: { children: React.ReactNode }) {
  const { supabase, user, profile, workspace } = await getContext();
  const { data: accounts } = await supabase
    .from("connected_accounts")
    .select("username, status")
    .eq("workspace_id", workspace.id)
    .order("created_at");

  return (
    <AppShell
      user={{ name: profile.fullName, email: user.email }}
      workspaceName={workspace.name}
      accounts={(accounts ?? []).map((a) => ({ username: a.username as string | null, status: a.status as string }))}
    >
      {children}
    </AppShell>
  );
}
