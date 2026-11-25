-- ChatFlow — indicadores do dashboard (Fase 2)
--
-- security invoker: roda com as permissões de quem chama, então o RLS se aplica.
-- Quem não é membro do workspace recebe tudo zerado, não um erro com dados.

create function public.dashboard_metrics(ws uuid, days integer default 7, tz text default 'UTC')
returns jsonb
language sql stable security invoker set search_path = '' as $$
  with
  bounds as (
    select (date_trunc('day', now() at time zone tz) - make_interval(days => greatest(days, 1) - 1)) at time zone tz as since
  ),
  msgs as (
    select m.direction, m.sender_type, m.sent_at
    from public.messages m, bounds b
    where m.workspace_id = ws and m.sent_at >= b.since
  ),
  series as (
    select d::date as day
    from bounds b, generate_series((b.since at time zone tz)::date, (now() at time zone tz)::date, interval '1 day') d
  )
  select jsonb_build_object(
    'total_contacts',        (select count(*) from public.contacts c where c.workspace_id = ws),
    'new_contacts',          (select count(*) from public.contacts c, bounds b where c.workspace_id = ws and c.created_at >= b.since),
    'messages_received',     (select count(*) from msgs where direction = 'inbound'),
    'messages_answered',     (select count(*) from msgs where direction = 'outbound'),
    'ai_messages',           (select count(*) from msgs where sender_type = 'ai'),
    'active_automations',    (select count(*) from public.automations a where a.workspace_id = ws and a.status = 'active'),
    'total_automations',     (select count(*) from public.automations a where a.workspace_id = ws),
    'automation_executions', (select count(*) from public.automation_executions e, bounds b where e.workspace_id = ws and e.started_at >= b.since),
    'by_day', coalesce((
      select jsonb_agg(jsonb_build_object(
        'day', s.day,
        'received', (select count(*) from msgs where direction = 'inbound' and (sent_at at time zone tz)::date = s.day),
        'answered', (select count(*) from msgs where direction = 'outbound' and (sent_at at time zone tz)::date = s.day)
      ) order by s.day)
      from series s
    ), '[]'::jsonb),
    'by_automation', coalesce((
      select jsonb_agg(x order by x ->> 'executions' desc)
      from (
        select jsonb_build_object('name', a.name, 'executions', count(e.id)) as x
        from public.automations a
        join public.automation_executions e on e.automation_id = a.id
        cross join bounds b
        where a.workspace_id = ws and e.started_at >= b.since
        group by a.id, a.name
        order by count(e.id) desc
        limit 8
      ) t
    ), '[]'::jsonb)
  );
$$;

revoke all on function public.dashboard_metrics(uuid, integer, text) from public, anon;
grant execute on function public.dashboard_metrics(uuid, integer, text) to authenticated;
