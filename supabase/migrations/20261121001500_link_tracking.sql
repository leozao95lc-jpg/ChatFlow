-- ChatFlow — funil com cliques e relatório por publicação.
--
-- tracked_links: cada link enviado num botão ganha um código próprio
--   (chatflow.../l/<codigo>). O clique passa pelo ChatFlow, é contado e
--   redireciona para o destino. Um código por envio: dá para saber QUEM
--   clicou e de QUAL publicação veio, sem nenhuma chamada à Meta.
-- instagram_media: cache das publicações (legenda, imagem, link) para o
--   relatório. Atualizado no máximo a cada 6 h com UMA chamada à Meta.

create table public.tracked_links (
  code            text primary key check (code ~ '^[A-Za-z0-9]{10}$'),
  workspace_id    uuid not null references public.workspaces (id) on delete cascade,
  automation_id   uuid references public.automations (id) on delete set null,
  execution_id    uuid references public.automation_executions (id) on delete set null,
  -- Exclusão de dados (LGPD) do contato apaga os links dele.
  contact_id      uuid references public.contacts (id) on delete cascade,
  media_id        text,
  node_key        text,
  target_url      text not null check (target_url ~ '^https://' and length(target_url) <= 2000),
  created_at      timestamptz not null default now(),
  -- Preenchido quando a Meta aceitou a mensagem (link criado e não enviado não conta).
  sent_at         timestamptz,
  first_clicked_at timestamptz,
  last_clicked_at timestamptz,
  click_count     integer not null default 0
);
create index tracked_links_ws_created on public.tracked_links (workspace_id, created_at desc);
create index tracked_links_automation on public.tracked_links (automation_id, created_at desc);
create index tracked_links_media on public.tracked_links (workspace_id, media_id);

create table public.instagram_media (
  account_id   uuid not null references public.connected_accounts (id) on delete cascade,
  media_id     text not null,
  workspace_id uuid not null references public.workspaces (id) on delete cascade,
  caption      text,
  media_type   text,
  permalink    text,
  thumbnail_url text,
  posted_at    timestamptz,
  fetched_at   timestamptz not null default now(),
  primary key (account_id, media_id)
);
create index instagram_media_ws on public.instagram_media (workspace_id, posted_at desc);

alter table public.tracked_links enable row level security;
alter table public.instagram_media enable row level security;
-- Equipe só lê; quem grava é o servidor (chave de serviço).
create policy members_select on public.tracked_links for select to authenticated using (public.is_member(workspace_id));
create policy members_select on public.instagram_media for select to authenticated using (public.is_member(workspace_id));
grant select on public.tracked_links, public.instagram_media to authenticated;
grant all on public.tracked_links, public.instagram_media to service_role;

-- Registra o clique e devolve o destino (null se o código não existe).
-- p_count = false: robô de prévia (Instagram/Facebook) — redireciona sem contar.
create or replace function public.register_click(p_code text, p_count boolean default true) returns text
language plpgsql security definer set search_path = '' as $$
declare
  target text;
begin
  if p_code !~ '^[A-Za-z0-9]{10}$' then return null; end if;
  if p_count then
    update public.tracked_links
       set click_count = click_count + 1,
           first_clicked_at = coalesce(first_clicked_at, now()),
           last_clicked_at = now()
     where code = p_code
    returning target_url into target;
  else
    select target_url into target from public.tracked_links where code = p_code;
  end if;
  return target;
end $$;
revoke all on function public.register_click(text, boolean) from public, anon, authenticated;
grant execute on function public.register_click(text, boolean) to service_role;

-- Relatório por publicação: pedidos (comentários com a palavra), links enviados,
-- pessoas que clicaram. security invoker: o RLS decide o que cada um vê.
create or replace function public.media_report(ws uuid, days integer default 30)
returns table (
  media_id text,
  comments bigint,
  requests bigint,
  sent bigint,
  tracked bigint,
  clicked bigint,
  last_request_at timestamptz
)
language sql stable security invoker set search_path = '' as $$
  with since as (select now() - make_interval(days => greatest(days, 1)) as t),
  c as (
    select e.payload -> 'raw' -> 'value' -> 'media' ->> 'id' as media_id, count(*) as n
      from public.webhook_events e, since
     where e.workspace_id = ws and e.kind = 'comentario' and not e.is_echo and e.received_at >= since.t
     group by 1
  ),
  x as (
    select x.context ->> 'mediaId' as media_id,
           count(*) as requests,
           count(*) filter (where x.status = 'completed') as completed,
           max(x.started_at) as last_at
      from public.automation_executions x, since
     where x.workspace_id = ws and x.context ->> 'mediaId' is not null and x.started_at >= since.t
       and x.status <> 'skipped'
     group by 1
  ),
  l as (
    select t.media_id, count(*) as sent, count(*) filter (where t.click_count > 0) as clicked
      from public.tracked_links t, since
     where t.workspace_id = ws and t.media_id is not null and t.sent_at is not null and t.created_at >= since.t
     group by 1
  )
  select m.media_id,
         coalesce(c.n, 0),
         coalesce(x.requests, 0),
         greatest(coalesce(l.sent, 0), coalesce(x.completed, 0)),
         coalesce(l.sent, 0),
         coalesce(l.clicked, 0),
         x.last_at
    from (select media_id from c union select media_id from x union select media_id from l) m
    left join c on c.media_id = m.media_id
    left join x on x.media_id = m.media_id
    left join l on l.media_id = m.media_id
   where m.media_id is not null
   order by coalesce(x.requests, 0) desc, coalesce(c.n, 0) desc;
$$;
revoke all on function public.media_report(uuid, integer) from public, anon;
grant execute on function public.media_report(uuid, integer) to authenticated;

-- Funil por automação: pedidos → enviados → pessoas que clicaram.
create or replace function public.automation_report(ws uuid, days integer default 30)
returns table (automation_id uuid, name text, requests bigint, sent bigint, tracked bigint, clicked bigint, failed bigint)
language sql stable security invoker set search_path = '' as $$
  with since as (select now() - make_interval(days => greatest(days, 1)) as t)
  select a.id, a.name,
         (select count(*) from public.automation_executions x, since
           where x.automation_id = a.id and x.started_at >= since.t and x.status <> 'skipped'),
         (select count(*) from public.automation_executions x, since
           where x.automation_id = a.id and x.started_at >= since.t and x.status = 'completed'),
         (select count(*) from public.tracked_links t, since
           where t.automation_id = a.id and t.sent_at is not null and t.created_at >= since.t),
         (select count(*) from public.tracked_links t, since
           where t.automation_id = a.id and t.sent_at is not null and t.click_count > 0 and t.created_at >= since.t),
         (select count(*) from public.automation_executions x, since
           where x.automation_id = a.id and x.started_at >= since.t and x.status = 'failed')
    from public.automations a
   where a.workspace_id = ws
   order by 3 desc, a.name;
$$;
revoke all on function public.automation_report(uuid, integer) from public, anon;
grant execute on function public.automation_report(uuid, integer) to authenticated;
