-- Testes do processamento de eventos (process_pending_events).
\set ON_ERROR_STOP 1
set client_min_messages = warning;
\o /dev/null

insert into auth.users (id, email) values ('00000000-0000-0000-0000-00000000000a', 'ana@teste.dev');
insert into public.connected_accounts (workspace_id, ig_user_id, username)
select workspace_id, 'IG-ANA', 'conta_ana' from public.workspace_members;

-- Helper para criar eventos
create function pg_temp.ev(k text, kind text, sender text, txt text, at timestamptz, echo boolean default false,
                           extra jsonb default '{}'::jsonb, acc text default 'IG-ANA') returns void language sql as $$
  insert into public.webhook_events (workspace_id, account_ig_id, source, event_key, field, kind, sender_ig_id, is_echo, payload, occurred_at)
  values ((select workspace_id from public.connected_accounts where ig_user_id = acc), acc, 'polling', k,
          case when kind = 'comentario' then 'comments' else 'messages' end, kind, sender, echo,
          jsonb_build_object('text', txt) || extra, at)
$$;

-- 1. Comentário: cria contato com origem comentário, sem conversa.
select pg_temp.ev('comments:c1', 'comentario', 'SEG-1', 'QUERO', '2026-11-19 10:00+00', false, '{"sender_username":"seguidora"}');
-- 2. Direct da mesma pessoa: reaproveita o contato, abre conversa e janela.
select pg_temp.ev('messages:m1', 'mensagem', 'SEG-1', 'Oi, quero o material', '2026-11-19 10:05+00', false, '{"sender_username":"seguidora","raw":{"conversation_id":"T1"}}');
-- 3. Resposta pelo app do Instagram (eco): entra como mensagem da equipe, contato = destinatário.
select pg_temp.ev('messages:m2', 'mensagem', 'IG-ANA', 'Claro! Segue o link', '2026-11-19 10:06+00', true, '{"recipient_ig_id":"SEG-1"}');
-- 4. Resposta da própria conta a um comentário: ignorada.
select pg_temp.ev('comments:c2', 'comentario', 'IG-ANA', 'Te mandei no direct', '2026-11-19 10:07+00', true);
-- 5. Evento de tipo sem tratamento: ignorado.
insert into public.webhook_events (workspace_id, account_ig_id, source, event_key, field, kind, payload, occurred_at)
select workspace_id, 'IG-ANA', 'webhook', 'messaging_seen:x', 'messaging_seen', 'outro', '{}', now() from public.connected_accounts;
-- 6. Eco sem destinatário conhecido: ignorado (não cria contato fantasma).
select pg_temp.ev('messages:m3', 'mensagem', 'IG-ANA', 'sem destino', '2026-11-19 10:08+00', true);

do $$
declare r jsonb;
begin
  set role service_role;
  r := public.process_pending_events(100);
  reset role;
  assert r = '{"processed": 3, "ignored": 3, "failed": 0}'::jsonb, 'contagem: ' || r::text;

  assert (select count(*) from public.contacts) = 1, 'um único contato para comentário + direct';
  assert (select source::text from public.contacts) = 'comment', 'origem = primeiro contato (comentário)';
  assert (select username from public.contacts) = 'seguidora', 'username';
  assert (select last_interaction_at from public.contacts) = '2026-11-19 10:05+00', 'última interação = última mensagem DO contato';

  assert (select count(*) from public.conversations) = 1, 'uma conversa';
  assert (select last_inbound_at from public.conversations) = '2026-11-19 10:05+00', 'janela aberta pela mensagem do contato';
  assert (select last_message_at from public.conversations) = '2026-11-19 10:06+00', 'última mensagem inclui a resposta';
  assert (select unread_count from public.conversations) = 1, 'só mensagem do contato conta como não lida';
  assert (select ig_thread_id from public.conversations) = 'T1', 'id da conversa na Meta';
  assert (select last_message_preview from public.conversations) = 'Claro! Segue o link', 'prévia da última mensagem';

  assert (select count(*) from public.messages) = 2, 'duas mensagens';
  assert (select sender_type::text from public.messages where ig_message_id = 'm2') = 'human', 'eco = equipe';
  assert (select handler::text from public.conversations) = 'human', 'resposta pelo app passa a conversa para a equipe';
  assert (select automation_paused from public.conversations), 'e pausa a automação';
  assert (select count(*) from public.webhook_events where kind = 'comentario' and contact_id is not null) = 1, 'comentário ligado ao contato (histórico)';
end $$;

-- 7. Mensagem antiga chegando depois (fora de ordem) não estraga a prévia nem as datas.
select pg_temp.ev('messages:m0', 'mensagem', 'SEG-1', 'mensagem antiga', '2026-11-19 09:00+00');
-- 8. Resposta enviada pelo ChatFlow já gravada; o eco chega depois com outro id: não duplica.
insert into public.messages (workspace_id, conversation_id, ig_message_id, direction, sender_type, text, sent_at)
select workspace_id, id, 'send-api-id', 'outbound', 'human', 'Resposta pelo ChatFlow', '2026-11-19 10:30+00' from public.conversations;
select pg_temp.ev('messages:eco-diferente', 'mensagem', 'IG-ANA', 'Resposta pelo ChatFlow', '2026-11-19 10:30:02+00', true, '{"recipient_ig_id":"SEG-1"}');
-- 9. Evento marcado com o workspace de uma conta, mas vindo de conta de outro workspace: ignorado.
insert into auth.users (id, email) values ('00000000-0000-0000-0000-00000000000b', 'bia@teste.dev');
insert into public.connected_accounts (workspace_id, ig_user_id, username)
select workspace_id, 'IG-BIA', 'conta_bia' from public.workspace_members where user_id = '00000000-0000-0000-0000-00000000000b';
-- evento com workspace de Ana mas conta de Bia: ignorado (conta não pertence ao workspace do evento)
insert into public.webhook_events (workspace_id, account_ig_id, source, event_key, field, kind, sender_ig_id, payload, occurred_at)
select (select workspace_id from public.connected_accounts where ig_user_id = 'IG-ANA'), 'IG-BIA', 'webhook', 'messages:cruzado', 'messages', 'mensagem', 'X', '{"text":"x"}', now();

do $$
declare r jsonb;
begin
  set role service_role;
  r := public.process_pending_events(100);
  reset role;
  assert r = '{"processed": 2, "ignored": 1, "failed": 0}'::jsonb, 'segunda rodada: ' || r::text;
  assert (select last_message_preview from public.conversations) = 'Resposta pelo ChatFlow', 'prévia = mensagem mais recente, não a antiga';
  assert (select last_inbound_at from public.conversations) = '2026-11-19 10:05+00', 'janela não regride';
  assert (select unread_count from public.conversations) = 2, 'mensagem antiga do contato conta como não lida';
  assert (select count(*) from public.messages where text = 'Resposta pelo ChatFlow') = 1, 'eco não duplica resposta do ChatFlow';
  assert (select count(*) from public.contacts) = 1, 'evento cruzado não criou contato';
  -- Rodar de novo não faz nada
  set role service_role;
  r := public.process_pending_events(100);
  reset role;
  assert r = '{"processed": 0, "ignored": 0, "failed": 0}'::jsonb, 'idempotente: ' || r::text;
end $$;

-- 9b. Eco de mensagem enviada pelo ChatFlow não muda quem atende.
update public.conversations set handler = 'automation', automation_paused = false;
insert into public.messages (workspace_id, conversation_id, ig_message_id, direction, sender_type, text, sent_at)
select workspace_id, id, 'auto-1', 'outbound', 'automation', 'Mensagem da automação', '2026-11-19 10:40+00' from public.conversations;
select pg_temp.ev('messages:auto-1', 'mensagem', 'IG-ANA', 'Mensagem da automação', '2026-11-19 10:40+00', true, '{"recipient_ig_id":"SEG-1"}');
do $$ begin
  set role service_role;
  perform public.process_pending_events(100);
  reset role;
  assert (select handler::text from public.conversations) = 'automation', 'eco do próprio ChatFlow não passa para a equipe';
  assert not (select automation_paused from public.conversations), 'nem pausa a automação';
end $$;

-- 9c. Resposta antiga pelo app: as 24 h com a equipe contam do horário da MENSAGEM.
update public.conversations set handler = 'automation', automation_paused = false, last_team_activity_at = null;
select pg_temp.ev('messages:antiga-app', 'mensagem', 'IG-ANA', 'oi amigo', now() - interval '3 days', true, '{"recipient_ig_id":"SEG-1"}');
do $$ begin
  set role service_role;
  perform public.process_pending_events(100);
  reset role;
  assert (select last_team_activity_at from public.conversations) < now() - interval '2 days',
    'atividade da equipe = horário da mensagem, não o do processamento';
end $$;

-- 10. Usuário logado não pode chamar o processamento.
set role authenticated;
set request.jwt.claim.sub = '00000000-0000-0000-0000-00000000000a';
do $$ begin
  perform public.process_pending_events(1);
  raise exception 'FALHA: usuário logado executou o processamento';
exception when insufficient_privilege then null;
end $$;
reset role;

-- 11. Falha isolada: um evento problemático não trava os outros.
create function pg_temp.boom() returns trigger language plpgsql as $$
begin if new.text = 'explode' then raise exception 'falha simulada'; end if; return new; end $$;
create trigger boom before insert on public.messages for each row execute function pg_temp.boom();
select pg_temp.ev('messages:bad', 'mensagem', 'SEG-2', 'explode', '2026-11-19 11:00+00');
select pg_temp.ev('messages:good', 'mensagem', 'SEG-3', 'tudo certo', '2026-11-19 11:01+00');
do $$
declare r jsonb;
begin
  set role service_role;
  r := public.process_pending_events(100);
  reset role;
  assert r = '{"processed": 1, "ignored": 0, "failed": 1}'::jsonb, 'falha isolada: ' || r::text;
  assert (select status::text from public.webhook_events where event_key = 'messages:bad') = 'failed';
  assert (select error from public.webhook_events where event_key = 'messages:bad') like '%falha simulada%';
  assert not exists (select 1 from public.contacts where ig_scoped_id = 'SEG-2'), 'evento com falha não deixa contato pela metade';
  assert exists (select 1 from public.contacts where ig_scoped_id = 'SEG-3'), 'evento seguinte processado';
end $$;

\echo 'Processamento: todos os testes passaram'
