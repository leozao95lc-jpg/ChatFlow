-- ChatFlow — editor de automações: rascunho, publicação e versões (Fase 4)
--
-- automation_nodes / automation_edges guardam o RASCUNHO que está no editor.
-- Publicar tira uma "foto" do rascunho em automation_versions (imutável).
-- O motor (Fase 5) executa sempre a versão publicada, e cada execução guarda o
-- número da versão: editar um fluxo ativo não muda execuções em andamento.

alter table public.automations
  add column published_version integer,
  add column published_at timestamptz,
  add column draft_updated_at timestamptz not null default now();

comment on column public.automations.version is 'Sem uso (legado da Fase 2). A versão em produção é published_version.';

-- Só fica ativa uma automação que tenha versão publicada.
alter table public.automations
  add constraint automations_active_needs_version check (status <> 'active' or published_version is not null);

create table public.automation_versions (
  id             uuid primary key default gen_random_uuid(),
  workspace_id   uuid not null,
  automation_id  uuid not null,
  version        integer not null check (version > 0),
  graph          jsonb not null,
  trigger_type   text not null,
  trigger_config jsonb not null,
  account_id     uuid,
  published_by   uuid references public.profiles (id) on delete set null,
  published_at   timestamptz not null default now(),
  unique (automation_id, version),
  foreign key (automation_id, workspace_id) references public.automations (id, workspace_id) on delete cascade
);
create index automation_versions_automation_idx on public.automation_versions (automation_id, version desc);

alter table public.automation_versions enable row level security;
-- Versões são imutáveis: membros leem e criam (pela função de publicação); ninguém altera.
create policy members_select on public.automation_versions for select to authenticated
  using ((select public.is_member(workspace_id)));
create policy members_insert on public.automation_versions for insert to authenticated
  with check ((select public.is_member(workspace_id)));
grant select, insert on public.automation_versions to authenticated;
grant all on public.automation_versions to service_role;
revoke all on public.automation_versions from anon;

-- O rascunho muda a cada salvamento: não vai para a auditoria (só publicação e status).
create or replace function public.audit_change() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  row_data jsonb := to_jsonb(coalesce(new, old));
  ws uuid := coalesce((row_data ->> 'workspace_id')::uuid, (row_data ->> 'id')::uuid);
  changed jsonb := '{}'::jsonb;
  k text;
begin
  if tg_op = 'UPDATE' then
    for k in select jsonb_object_keys(to_jsonb(new)) loop
      if k not in ('updated_at', 'last_polled_at', 'last_error', 'draft_updated_at', 'trigger_config')
         and to_jsonb(new) -> k is distinct from to_jsonb(old) -> k then
        changed := changed || jsonb_build_object(k, to_jsonb(new) -> k);
      end if;
    end loop;
    if changed = '{}'::jsonb then return new; end if;
  end if;

  if tg_op = 'DELETE' and not exists (select 1 from public.workspaces w where w.id = ws) then
    return old;
  end if;

  insert into public.audit_logs (workspace_id, actor_id, action, entity, entity_id, metadata)
  values (
    ws, (select auth.uid()), lower(tg_op), tg_table_name,
    coalesce(row_data ->> 'id', row_data ->> 'user_id'),
    case when tg_op = 'UPDATE' then changed else '{}'::jsonb end
  );
  return coalesce(new, old);
end $$;

-- ---------------------------------------------------------------------------
-- Salvar o rascunho: troca nós e conexões numa única transação.
-- security invoker: o RLS decide se o usuário pode mexer nesta automação.
-- ---------------------------------------------------------------------------
create function public.save_automation_graph(
  p_automation uuid,
  p_name text,
  p_nodes jsonb,
  p_edges jsonb,
  p_trigger_type text,
  p_trigger_config jsonb,
  p_account uuid
) returns void
language plpgsql security invoker set search_path = '' as $$
declare ws uuid;
begin
  update public.automations
     set name = p_name, trigger_type = p_trigger_type, trigger_config = coalesce(p_trigger_config, '{}'::jsonb),
         account_id = p_account, draft_updated_at = now()
   where id = p_automation
  returning workspace_id into ws;
  if ws is null then
    raise exception 'Automação não encontrada' using errcode = 'P0002';
  end if;

  delete from public.automation_nodes where automation_id = p_automation; -- conexões saem em cascata

  insert into public.automation_nodes (workspace_id, automation_id, node_key, type, config, position_x, position_y)
  select ws, p_automation, n ->> 'key', (n ->> 'type')::public.node_type, coalesce(n -> 'config', '{}'::jsonb),
         coalesce((n ->> 'x')::double precision, 0), coalesce((n ->> 'y')::double precision, 0)
  from jsonb_array_elements(coalesce(p_nodes, '[]'::jsonb)) n;

  insert into public.automation_edges (workspace_id, automation_id, source_node_key, target_node_key, source_handle)
  select ws, p_automation, e ->> 'source', e ->> 'target', nullif(e ->> 'handle', '')
  from jsonb_array_elements(coalesce(p_edges, '[]'::jsonb)) e;
end $$;

-- ---------------------------------------------------------------------------
-- Publicar: grava a foto do rascunho como nova versão e ativa a automação.
-- A validação das regras (incluindo as da Meta) é feita antes, no servidor do app.
-- ---------------------------------------------------------------------------
create function public.publish_automation(p_automation uuid) returns integer
language plpgsql security invoker set search_path = '' as $$
declare
  a public.automations%rowtype;
  v integer;
  g jsonb;
begin
  select * into a from public.automations where id = p_automation for update;
  if a.id is null then
    raise exception 'Automação não encontrada' using errcode = 'P0002';
  end if;

  g := jsonb_build_object(
    'nodes', coalesce((
      select jsonb_agg(jsonb_build_object('key', n.node_key, 'type', n.type, 'config', n.config) order by n.node_key)
      from public.automation_nodes n where n.automation_id = a.id), '[]'::jsonb),
    'edges', coalesce((
      select jsonb_agg(jsonb_build_object('source', e.source_node_key, 'target', e.target_node_key, 'handle', e.source_handle)
                       order by e.source_node_key, e.source_handle, e.target_node_key)
      from public.automation_edges e where e.automation_id = a.id), '[]'::jsonb)
  );

  select coalesce(max(version), 0) + 1 into v from public.automation_versions where automation_id = a.id;

  insert into public.automation_versions
    (workspace_id, automation_id, version, graph, trigger_type, trigger_config, account_id, published_by)
  values (a.workspace_id, a.id, v, g, a.trigger_type, a.trigger_config, a.account_id, (select auth.uid()));

  update public.automations
     set published_version = v, published_at = now(), status = 'active'
   where id = a.id;
  return v;
end $$;

revoke all on function public.save_automation_graph(uuid, text, jsonb, jsonb, text, jsonb, uuid) from public, anon;
revoke all on function public.publish_automation(uuid) from public, anon;
grant execute on function public.save_automation_graph(uuid, text, jsonb, jsonb, text, jsonb, uuid) to authenticated;
grant execute on function public.publish_automation(uuid) to authenticated;
