-- ChatFlow — correção: as 24 h "com a equipe" contam da MENSAGEM da equipe,
-- não do momento em que o ChatFlow processou a mensagem (Fase 5).
--
-- Antes, ao importar mensagens antigas enviadas pelo app do Instagram, a conversa
-- passava para a equipe com last_team_activity_at = agora, prendendo contatos por
-- 24 h mesmo quando a última mensagem da equipe era de dias atrás.

-- 1. O gatilho usa "agora" (ação feita na tela), exceto quando o processamento de
--    mensagens avisa que está gravando o horário real da mensagem.
create or replace function public.touch_team_activity_on_conversation() returns trigger
language plpgsql set search_path = '' as $$
begin
  if coalesce(current_setting('chatflow.keep_team_ts', true), '') = 'on' then
    return new;
  end if;
  if (new.handler = 'human' and old.handler is distinct from 'human')
     or (new.automation_paused and not old.automation_paused) then
    new.last_team_activity_at := now();
  end if;
  return new;
end $$;

-- 2. Processamento: resposta pelo app usa o horário da própria mensagem.
create or replace function public.process_pending_events(max_events integer default 200)
returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  ev public.webhook_events%rowtype;
  acc public.connected_accounts%rowtype;
  inbound boolean;
  contact_ig text;
  uname text;
  ct uuid;
  conv uuid;
  mid text;
  txt text;
  n_processed integer := 0;
  n_ignored integer := 0;
  n_failed integer := 0;
begin
  for ev in
    select * from public.webhook_events
    where status = 'received'
    order by occurred_at, received_at
    limit greatest(max_events, 1)
    for update skip locked
  loop
    begin
      select * into acc from public.connected_accounts
      where ig_user_id = ev.account_ig_id and workspace_id = ev.workspace_id;

      inbound := not ev.is_echo;
      contact_ig := case when inbound then ev.sender_ig_id else ev.payload ->> 'recipient_ig_id' end;

      if acc.id is null
         or ev.kind not in ('mensagem', 'comentario')
         or (ev.kind = 'comentario' and not inbound)
         or contact_ig is null
         or contact_ig = acc.ig_user_id then
        update public.webhook_events set status = 'ignored', processed_at = now() where id = ev.id;
        n_ignored := n_ignored + 1;
        continue;
      end if;

      uname := nullif(case when inbound then ev.payload ->> 'sender_username' else ev.payload ->> 'recipient_username' end, '');
      txt := ev.payload ->> 'text';

      insert into public.contacts as c (workspace_id, account_id, ig_scoped_id, username, source, first_seen_at, last_interaction_at)
      values (
        acc.workspace_id, acc.id, contact_ig, uname,
        (case when ev.kind = 'comentario' then 'comment' else 'direct' end)::public.contact_source,
        ev.occurred_at,
        case when inbound then ev.occurred_at end
      )
      on conflict (account_id, ig_scoped_id) do update set
        username            = coalesce(excluded.username, c.username),
        first_seen_at       = least(c.first_seen_at, excluded.first_seen_at),
        last_interaction_at = greatest(c.last_interaction_at, excluded.last_interaction_at)
      returning id into ct;

      if ev.kind = 'comentario' then
        update public.webhook_events set status = 'processed', processed_at = now(), contact_id = ct where id = ev.id;
        n_processed := n_processed + 1;
        continue;
      end if;

      insert into public.conversations as v
        (workspace_id, account_id, contact_id, ig_thread_id, last_message_at, last_inbound_at, unread_count, last_message_preview)
      values (
        acc.workspace_id, acc.id, ct, ev.payload -> 'raw' ->> 'conversation_id', ev.occurred_at,
        case when inbound then ev.occurred_at end,
        case when inbound then 1 else 0 end,
        left(txt, 140)
      )
      on conflict (account_id, contact_id) do update set
        ig_thread_id         = coalesce(v.ig_thread_id, excluded.ig_thread_id),
        last_inbound_at      = greatest(v.last_inbound_at, excluded.last_inbound_at),
        unread_count         = v.unread_count + excluded.unread_count,
        last_message_preview = case when excluded.last_message_at >= coalesce(v.last_message_at, '-infinity')
                                    then excluded.last_message_preview else v.last_message_preview end,
        last_message_at      = greatest(v.last_message_at, excluded.last_message_at)
      returning id into conv;

      mid := nullif(substring(ev.event_key from '^messages:(.+)$'), '');

      if not inbound and exists (
        select 1 from public.messages m
        where m.conversation_id = conv and m.direction = 'outbound'
          and (m.ig_message_id = mid
               or (m.text is not distinct from txt and abs(extract(epoch from m.sent_at - ev.occurred_at)) < 300))
      ) then
        update public.webhook_events set status = 'processed', processed_at = now(), contact_id = ct where id = ev.id;
        n_processed := n_processed + 1;
        continue;
      end if;

      insert into public.messages (workspace_id, conversation_id, ig_message_id, direction, sender_type, text, payload, sent_at)
      values (
        acc.workspace_id, conv, mid,
        (case when inbound then 'inbound' else 'outbound' end)::public.message_direction,
        (case when inbound then 'contact' else 'human' end)::public.message_sender,
        txt,
        jsonb_build_object('event_id', ev.id, 'source', ev.source, 'via', case when inbound then null else 'instagram_app' end),
        ev.occurred_at
      )
      on conflict (workspace_id, ig_message_id) where ig_message_id is not null do nothing;

      -- Resposta da equipe pelo app do Instagram: conversa com a equipe, contando
      -- as 24 h a partir do horário DA MENSAGEM.
      if not inbound then
        perform set_config('chatflow.keep_team_ts', 'on', true);
        update public.conversations
           set handler = 'human',
               automation_paused = true,
               last_team_activity_at = greatest(coalesce(last_team_activity_at, ev.occurred_at), ev.occurred_at)
         where id = conv;
        perform set_config('chatflow.keep_team_ts', 'off', true);
      end if;

      update public.webhook_events set status = 'processed', processed_at = now(), contact_id = ct where id = ev.id;
      n_processed := n_processed + 1;
    exception when others then
      update public.webhook_events set status = 'failed', error = left(sqlerrm, 500), processed_at = now() where id = ev.id;
      n_failed := n_failed + 1;
    end;
  end loop;

  return jsonb_build_object('processed', n_processed, 'ignored', n_ignored, 'failed', n_failed);
end $$;

revoke all on function public.process_pending_events(integer) from public, anon, authenticated;
grant execute on function public.process_pending_events(integer) to service_role;

-- 3. Corrige os dados: horário real da última mensagem da equipe em cada conversa.
--    Voltam para a automação as conversas cuja última mensagem da equipe tem mais de
--    24 h e as que não têm nenhuma mensagem da equipe (o horário delas veio do defeito).
update public.conversations c
   set last_team_activity_at = m.last_sent
  from (select conversation_id, max(sent_at) as last_sent
          from public.messages where sender_type = 'human' group by conversation_id) m
 where m.conversation_id = c.id;

update public.conversations
   set handler = 'automation', automation_paused = false, assigned_to = null
 where (handler = 'human' or automation_paused)
   and (last_team_activity_at is null
        or last_team_activity_at < now() - interval '24 hours'
        or not exists (select 1 from public.messages m where m.conversation_id = conversations.id and m.sender_type = 'human'));
