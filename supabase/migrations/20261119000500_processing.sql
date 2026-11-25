-- ChatFlow — processamento de eventos em contatos, conversas e mensagens (Fase 3)
--
-- Cada evento gravado em webhook_events (por webhook ou consulta periódica) é
-- transformado aqui, numa única transação por evento:
--   * comentário  → contato (origem "comentário"); NÃO abre conversa: comentário
--                   não abre a janela de 24 h do Direct.
--   * mensagem    → contato + conversa + mensagem. Mensagem do contato abre a
--                   janela de 24 h (last_inbound_at). Mensagem enviada pela conta
--                   pelo app do Instagram (eco) entra como resposta da equipe e
--                   pausa a automação daquela conversa.
-- "for update skip locked" permite rodar em paralelo (webhook e consulta ao mesmo
-- tempo) sem processar o mesmo evento duas vezes. Um evento com problema é marcado
-- como "failed" sem travar os demais.

alter table public.webhook_events
  add column contact_id uuid references public.contacts (id) on delete set null;
create index webhook_events_contact_idx on public.webhook_events (contact_id, occurred_at desc)
  where contact_id is not null;

alter table public.conversations add column last_message_preview text;

create function public.process_pending_events(max_events integer default 200)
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

      -- Fora do escopo: conta não conectada, tipo sem tratamento, resposta da própria
      -- conta a um comentário, ou mensagem sem contato identificável.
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

      -- Contato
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

      -- Conversa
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

      -- Mensagem. A chave do evento é "messages:<id da Meta>".
      mid := nullif(substring(ev.event_key from '^messages:(.+)$'), '');

      -- Resposta enviada pelo próprio ChatFlow já está gravada; o eco que chega depois
      -- é descartado pelo id da Meta ou, se o id não bater, pelo mesmo texto em até 5 min.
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

      -- Alguém da equipe respondeu pelo app do Instagram: a conversa passa para a
      -- equipe e a automação pausa, para robô e pessoa não responderem juntos.
      -- (Mensagens enviadas pelo próprio ChatFlow já saíram no bloco anterior.)
      if not inbound then
        update public.conversations set handler = 'human', automation_paused = true where id = conv;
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

-- Processa o que já estava gravado (testes da Fase 2).
select public.process_pending_events(100000);
