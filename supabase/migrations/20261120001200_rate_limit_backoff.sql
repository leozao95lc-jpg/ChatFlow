-- ChatFlow — picos de comentários com cota pequena da Meta.
--
-- 1. Pausa crescente: cada bloqueio seguido da Meta dobra a pausa da conta
--    (15 → 30 → 60 → 120 min), em vez de testar a cada 15 min e gastar cota
--    à toa. Uma chamada bem-sucedida zera a sequência.
-- 2. Fila justa: depois da pausa, quem comentou primeiro recebe primeiro.

alter table public.connected_accounts
  add column rate_limit_streak integer not null default 0 check (rate_limit_streak >= 0);

-- Campo operacional: fora da auditoria (como os demais da cota).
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
      if k not in ('updated_at', 'last_polled_at', 'last_error', 'draft_updated_at', 'trigger_config',
                   'rate_limited_until', 'meta_usage_pct', 'poll_cursor', 'rate_limit_streak')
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

-- Registra um bloqueio da Meta e devolve até quando a conta fica pausada.
-- p_min_minutes: o mínimo que a própria Meta pediu (cabeçalho), se informou.
create or replace function public.mark_rate_limited(p_account uuid, p_min_minutes integer, p_message text)
returns timestamptz
language plpgsql security definer set search_path = '' as $$
declare
  until timestamptz;
begin
  update public.connected_accounts
     set rate_limit_streak = rate_limit_streak + 1,
         rate_limited_until = now() + make_interval(mins =>
           greatest(coalesce(p_min_minutes, 0), least(120, 15 * power(2, least(rate_limit_streak, 3))::integer))),
         last_error = left(p_message, 500)
   where id = p_account
  returning rate_limited_until into until;
  return until;
end $$;

-- Chamada bem-sucedida: encerra a sequência de bloqueios.
create or replace function public.clear_rate_limit(p_account uuid) returns void
language sql security definer set search_path = '' as $$
  update public.connected_accounts
     set rate_limit_streak = 0, rate_limited_until = null
   where id = p_account and (rate_limit_streak > 0 or rate_limited_until is not null);
$$;

-- Fila justa: devolve as execuções vencidas na ordem de chegada.
create or replace function public.claim_due_executions(max_executions integer default 50)
returns setof public.automation_executions
language plpgsql security definer set search_path = '' as $$
begin
  update public.automation_executions
     set status = 'failed', error = 'Interrompida (o servidor parou no meio da execução).', finished_at = now(), locked_until = null
   where status = 'running' and locked_until < now();

  return query
  with claimed as (
    update public.automation_executions x
       set status = 'running', locked_until = now() + interval '2 minutes'
     where x.id in (
       select id from public.automation_executions
        where status = 'waiting' and resume_at <= now()
        order by resume_at, started_at
        limit greatest(max_executions, 1)
        for update skip locked)
    returning x.*)
  select * from claimed order by resume_at, started_at;
end $$;

revoke all on function public.mark_rate_limited(uuid, integer, text) from public, anon, authenticated;
revoke all on function public.clear_rate_limit(uuid) from public, anon, authenticated;
revoke all on function public.claim_due_executions(integer) from public, anon, authenticated;
grant execute on function public.mark_rate_limited(uuid, integer, text) to service_role;
grant execute on function public.clear_rate_limit(uuid) to service_role;
grant execute on function public.claim_due_executions(integer) to service_role;
