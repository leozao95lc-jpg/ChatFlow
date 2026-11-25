-- ChatFlow — controle de acesso (Row Level Security), cadastro e auditoria (Fase 2)
--
-- Regras:
--   * Quem não é membro de um workspace não enxerga nada dele.
--   * agent: opera CRM, conversas, etiquetas, automações e base de conhecimento.
--   * admin/owner: além disso, configurações de IA, contas conectadas e workspace.
--   * owner: gerencia membros.
--   * Tokens (account_credentials), eventos e execuções só são gravados pelo backend.

-- ---------------------------------------------------------------------------
-- Funções auxiliares (security definer para não recursar no RLS de workspace_members)
-- ---------------------------------------------------------------------------
create function public.is_member(ws uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.workspace_members m
    where m.workspace_id = ws and m.user_id = (select auth.uid())
  );
$$;

create function public.has_role(ws uuid, roles public.member_role[]) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.workspace_members m
    where m.workspace_id = ws and m.user_id = (select auth.uid()) and m.role = any (roles)
  );
$$;

revoke all on function public.is_member(uuid) from public, anon;
revoke all on function public.has_role(uuid, public.member_role[]) from public, anon;
grant execute on function public.is_member(uuid) to authenticated, service_role;
grant execute on function public.has_role(uuid, public.member_role[]) to authenticated, service_role;

-- ---------------------------------------------------------------------------
-- RLS ligado em todas as tabelas
-- ---------------------------------------------------------------------------
do $$
declare t text;
begin
  foreach t in array array[
    'workspaces', 'profiles', 'workspace_members', 'connected_accounts', 'account_credentials',
    'contacts', 'tags', 'contact_tags', 'conversations', 'messages', 'automations',
    'automation_nodes', 'automation_edges', 'webhook_events', 'automation_executions',
    'knowledge_base', 'ai_settings', 'audit_logs'
  ] loop
    execute format('alter table public.%I enable row level security', t);
  end loop;
end $$;

-- Ninguém além do backend toca nos tokens. Sem política = sem acesso; o revoke é
-- uma segunda barreira caso alguém crie uma política por engano.
revoke all on public.account_credentials from anon, authenticated;

-- O anônimo (não logado) não acessa nenhuma tabela.
revoke all on all tables in schema public from anon;

-- ---------------------------------------------------------------------------
-- Tabelas operacionais: qualquer membro lê e escreve no próprio workspace
-- ---------------------------------------------------------------------------
do $$
declare t text;
begin
  foreach t in array array[
    'contacts', 'tags', 'contact_tags', 'conversations', 'messages',
    'automations', 'automation_nodes', 'automation_edges', 'knowledge_base'
  ] loop
    execute format($f$create policy members_select on public.%I for select to authenticated
                      using ((select public.is_member(workspace_id)))$f$, t);
    execute format($f$create policy members_insert on public.%I for insert to authenticated
                      with check ((select public.is_member(workspace_id)))$f$, t);
    execute format($f$create policy members_update on public.%I for update to authenticated
                      using ((select public.is_member(workspace_id)))
                      with check ((select public.is_member(workspace_id)))$f$, t);
    execute format($f$create policy members_delete on public.%I for delete to authenticated
                      using ((select public.is_member(workspace_id)))$f$, t);
  end loop;
end $$;

-- Somente leitura para membros (gravação pelo backend com service role)
create policy members_select on public.webhook_events for select to authenticated
  using ((select public.is_member(workspace_id)));
create policy members_select on public.automation_executions for select to authenticated
  using ((select public.is_member(workspace_id)));
create policy members_select on public.audit_logs for select to authenticated
  using ((select public.is_member(workspace_id)));

-- Contas conectadas: membros veem; admin/owner alteram ou removem.
-- A criação acontece no backend (fluxo OAuth), nunca pelo navegador.
create policy members_select on public.connected_accounts for select to authenticated
  using ((select public.is_member(workspace_id)));
create policy admins_update on public.connected_accounts for update to authenticated
  using ((select public.has_role(workspace_id, '{owner,admin}')))
  with check ((select public.has_role(workspace_id, '{owner,admin}')));
create policy admins_delete on public.connected_accounts for delete to authenticated
  using ((select public.has_role(workspace_id, '{owner,admin}')));

-- Configurações de IA
create policy members_select on public.ai_settings for select to authenticated
  using ((select public.is_member(workspace_id)));
create policy admins_insert on public.ai_settings for insert to authenticated
  with check ((select public.has_role(workspace_id, '{owner,admin}')));
create policy admins_update on public.ai_settings for update to authenticated
  using ((select public.has_role(workspace_id, '{owner,admin}')))
  with check ((select public.has_role(workspace_id, '{owner,admin}')));

-- Workspace
create policy members_select on public.workspaces for select to authenticated
  using ((select public.is_member(id)));
create policy admins_update on public.workspaces for update to authenticated
  using ((select public.has_role(id, '{owner,admin}')))
  with check ((select public.has_role(id, '{owner,admin}')));
create policy owners_delete on public.workspaces for delete to authenticated
  using ((select public.has_role(id, '{owner}')));

-- Membros: veem a equipe do próprio workspace; só owner gerencia.
create policy members_select on public.workspace_members for select to authenticated
  using ((select public.is_member(workspace_id)));
create policy owners_insert on public.workspace_members for insert to authenticated
  with check ((select public.has_role(workspace_id, '{owner}')));
create policy owners_update on public.workspace_members for update to authenticated
  using ((select public.has_role(workspace_id, '{owner}')))
  with check ((select public.has_role(workspace_id, '{owner}')));
create policy owners_delete on public.workspace_members for delete to authenticated
  using ((select public.has_role(workspace_id, '{owner}')));

-- Impede ficar sem nenhum owner (remoção ou rebaixamento do último).
create function public.keep_one_owner() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if old.role = 'owner' and (tg_op = 'DELETE' or new.role <> 'owner') then
    -- Exclusão em cascata do próprio workspace é permitida.
    if not exists (select 1 from public.workspaces w where w.id = old.workspace_id) then
      return coalesce(new, old);
    end if;
    if not exists (
      select 1 from public.workspace_members m
      where m.workspace_id = old.workspace_id and m.role = 'owner' and m.user_id <> old.user_id
    ) then
      raise exception 'O workspace precisa ter pelo menos um owner';
    end if;
  end if;
  return coalesce(new, old);
end $$;
create trigger keep_one_owner before update or delete on public.workspace_members
  for each row execute function public.keep_one_owner();

-- Perfis: cada um vê o próprio e os colegas de workspace; edita só o próprio.
create policy self_or_colleague_select on public.profiles for select to authenticated
  using (
    id = (select auth.uid())
    or exists (
      select 1 from public.workspace_members mine
      join public.workspace_members theirs on theirs.workspace_id = mine.workspace_id
      where mine.user_id = (select auth.uid()) and theirs.user_id = profiles.id
    )
  );
create policy self_update on public.profiles for update to authenticated
  using (id = (select auth.uid())) with check (id = (select auth.uid()));

-- ---------------------------------------------------------------------------
-- Novo usuário: cria perfil, workspace próprio e o torna owner
-- ---------------------------------------------------------------------------
create function public.handle_new_user() returns trigger
language plpgsql security definer set search_path = '' as $$
declare ws uuid;
begin
  insert into public.profiles (id, email, full_name)
  values (new.id, new.email, nullif(new.raw_user_meta_data ->> 'full_name', ''));

  insert into public.workspaces (name) values ('Meu espaço de trabalho') returning id into ws;
  insert into public.workspace_members (workspace_id, user_id, role) values (ws, new.id, 'owner');
  insert into public.ai_settings (workspace_id) values (ws);
  return new;
end $$;

create trigger on_auth_user_created after insert on auth.users
  for each row execute function public.handle_new_user();

-- ---------------------------------------------------------------------------
-- Auditoria automática de mudanças sensíveis
-- ---------------------------------------------------------------------------
create function public.audit_change() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  row_data jsonb := to_jsonb(coalesce(new, old));
  ws uuid := coalesce((row_data ->> 'workspace_id')::uuid, (row_data ->> 'id')::uuid);
  changed jsonb := '{}'::jsonb;
  k text;
begin
  if tg_op = 'UPDATE' then
    for k in select jsonb_object_keys(to_jsonb(new)) loop
      -- Campos operacionais (consulta periódica) mudam a cada minuto: não são auditados.
      if k not in ('updated_at', 'last_polled_at', 'last_error') and to_jsonb(new) -> k is distinct from to_jsonb(old) -> k then
        changed := changed || jsonb_build_object(k, to_jsonb(new) -> k);
      end if;
    end loop;
    if changed = '{}'::jsonb then return new; end if;
  end if;

  -- Ao apagar o workspace inteiro, não há onde registrar.
  if tg_op = 'DELETE' and not exists (select 1 from public.workspaces w where w.id = ws) then
    return old;
  end if;

  insert into public.audit_logs (workspace_id, actor_id, action, entity, entity_id, metadata)
  values (
    ws,
    (select auth.uid()),
    lower(tg_op),
    tg_table_name,
    coalesce(row_data ->> 'id', row_data ->> 'user_id'),
    case when tg_op = 'UPDATE' then changed else '{}'::jsonb end
  );
  return coalesce(new, old);
end $$;

do $$
declare t text;
begin
  foreach t in array array['connected_accounts', 'automations', 'workspace_members', 'ai_settings', 'knowledge_base'] loop
    execute format('create trigger audit_change after insert or update or delete on public.%I
                    for each row execute function public.audit_change()', t);
  end loop;
end $$;
