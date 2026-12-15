-- ChatFlow — C2: cadastro público, plano por espaço de trabalho e limites.
--
-- 1) Cada espaço tem um plano. Hoje só existe o "gratis" (sem cobrança); os pagos
--    entram depois, acrescentando o identificador aqui e em src/lib/plans.ts.
-- 2) Só o servidor muda o plano. A regra de administrador permitia atualizar a linha
--    inteira; agora a permissão de escrita fica restrita ao nome.
-- 3) Cadastro público: o nome do espaço de trabalho vem do formulário (user_metadata,
--    que é controlado pelo próprio usuário, então só é usado como texto de exibição).

alter table public.workspaces
  add column if not exists plan text not null default 'gratis'
  check (plan in ('gratis'));

revoke update on public.workspaces from authenticated;
grant update (name) on public.workspaces to authenticated;

create or replace function public.handle_new_user() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  ws uuid;
  invited_ws uuid;
  invited_role public.member_role;
  ws_name text;
begin
  insert into public.profiles (id, email, full_name)
  values (new.id, new.email, nullif(new.raw_user_meta_data ->> 'full_name', ''));

  begin
    invited_ws := (new.raw_app_meta_data ->> 'chatflow_workspace')::uuid;
    invited_role := coalesce((new.raw_app_meta_data ->> 'chatflow_role')::public.member_role, 'agent');
  exception when others then
    invited_ws := null;
  end;

  if invited_ws is not null and exists (select 1 from public.workspaces w where w.id = invited_ws) then
    -- Convite nunca cria proprietário: no máximo administrador.
    insert into public.workspace_members (workspace_id, user_id, role)
    values (invited_ws, new.id, case when invited_role = 'owner' then 'admin' else invited_role end);
    return new;
  end if;

  -- Cadastro público: o nome informado vira o nome do espaço (até 120 caracteres).
  ws_name := left(trim(coalesce(new.raw_user_meta_data ->> 'workspace_name', '')), 120);
  if ws_name = '' then
    ws_name := 'Meu espaço de trabalho';
  end if;

  insert into public.workspaces (name) values (ws_name) returning id into ws;
  insert into public.workspace_members (workspace_id, user_id, role) values (ws, new.id, 'owner');
  insert into public.ai_settings (workspace_id) values (ws);
  return new;
end $$;
