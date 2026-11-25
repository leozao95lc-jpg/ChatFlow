-- ChatFlow — motor de execução (Fase 5)

-- Modo de teste: a automação só responde a contas listadas até ser liberada.
alter table public.automations
  add column test_mode boolean not null default true,
  add column test_usernames text[] not null default '{}';

-- Campos livres do contato (respostas guardadas pelo bloco Pergunta)
alter table public.contacts add column fields jsonb not null default '{}'::jsonb;

-- Eventos já usados pelo motor
alter table public.webhook_events add column dispatched_at timestamptz;
create index webhook_events_dispatch_idx on public.webhook_events (occurred_at)
  where status = 'processed' and dispatched_at is null;
-- O que chegou antes do motor existir NÃO dispara automações (evita responder mensagens antigas).
update public.webhook_events set dispatched_at = now() where dispatched_at is null;

-- Execuções
alter table public.automation_executions
  add column account_id uuid references public.connected_accounts (id) on delete cascade,
  add column waiting_for text check (waiting_for in ('reply', 'timer')),
  add column locked_until timestamptz,
  add column step_count integer not null default 0;
create index automation_executions_contact_idx on public.automation_executions (contact_id, automation_id, started_at desc);
create index automation_executions_waiting_reply_idx on public.automation_executions (contact_id)
  where status = 'waiting' and waiting_for = 'reply';

create table public.automation_execution_steps (
  id           bigint generated always as identity primary key,
  workspace_id uuid not null references public.workspaces (id) on delete cascade,
  execution_id uuid not null references public.automation_executions (id) on delete cascade,
  node_key     text,
  node_type    text,
  status       text not null check (status in ('ok', 'skipped', 'failed', 'waiting')),
  detail       text not null default '',
  created_at   timestamptz not null default now()
);
create index automation_execution_steps_exec_idx on public.automation_execution_steps (execution_id, id);
alter table public.automation_execution_steps enable row level security;
create policy members_select on public.automation_execution_steps for select to authenticated
  using ((select public.is_member(workspace_id)));
grant select on public.automation_execution_steps to authenticated;
grant all on public.automation_execution_steps to service_role;
revoke all on public.automation_execution_steps from anon;

-- Uma única resposta privada por comentário (regra da Meta), garantida pelo banco.
create table public.comment_private_replies (
  comment_id   text primary key,
  workspace_id uuid not null references public.workspaces (id) on delete cascade,
  execution_id uuid references public.automation_executions (id) on delete set null,
  created_at   timestamptz not null default now()
);
alter table public.comment_private_replies enable row level security; -- sem políticas: só o backend
revoke all on public.comment_private_replies from anon, authenticated;
grant all on public.comment_private_replies to service_role;

-- ---------------------------------------------------------------------------
-- Pega eventos processados ainda não usados pelo motor. "skip locked" permite
-- webhook e consulta periódica rodarem juntos sem disparar o mesmo evento duas vezes.
-- ---------------------------------------------------------------------------
create function public.claim_events_for_dispatch(max_events integer default 100)
returns setof public.webhook_events
language sql security definer set search_path = '' as $$
  update public.webhook_events e
     set dispatched_at = now()
   where e.id in (
     select id from public.webhook_events
      where status = 'processed' and dispatched_at is null
      order by occurred_at
      limit greatest(max_events, 1)
      for update skip locked)
  returning e.*;
$$;

-- Execuções cuja espera venceu. Execuções que ficaram "rodando" por queda do
-- servidor são encerradas como falha (retomá-las poderia repetir um envio).
create function public.claim_due_executions(max_executions integer default 50)
returns setof public.automation_executions
language plpgsql security definer set search_path = '' as $$
begin
  update public.automation_executions
     set status = 'failed', error = 'Interrompida (o servidor parou no meio da execução).', finished_at = now(), locked_until = null
   where status = 'running' and locked_until < now();

  return query
  update public.automation_executions x
     set status = 'running', locked_until = now() + interval '2 minutes'
   where x.id in (
     select id from public.automation_executions
      where status = 'waiting' and resume_at <= now()
      order by resume_at
      limit greatest(max_executions, 1)
      for update skip locked)
  returning x.*;
end $$;

-- Pega para si uma execução que espera resposta do contato (evita duas retomadas simultâneas).
create function public.claim_waiting_reply(p_contact uuid)
returns setof public.automation_executions
language sql security definer set search_path = '' as $$
  update public.automation_executions x
     set status = 'running', locked_until = now() + interval '2 minutes'
   where x.id = (
     select id from public.automation_executions
      where contact_id = p_contact and status = 'waiting' and waiting_for = 'reply'
      order by started_at desc
      limit 1
      for update skip locked)
  returning x.*;
$$;

revoke all on function public.claim_events_for_dispatch(integer) from public, anon, authenticated;
revoke all on function public.claim_due_executions(integer) from public, anon, authenticated;
revoke all on function public.claim_waiting_reply(uuid) from public, anon, authenticated;
grant execute on function public.claim_events_for_dispatch(integer) to service_role;
grant execute on function public.claim_due_executions(integer) to service_role;
grant execute on function public.claim_waiting_reply(uuid) to service_role;
