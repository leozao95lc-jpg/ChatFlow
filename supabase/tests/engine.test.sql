-- Testes das funções de suporte do motor.
\set ON_ERROR_STOP 1
set client_min_messages = warning;
\o /dev/null

insert into auth.users (id, email) values ('00000000-0000-0000-0000-00000000000a', 'ana@teste.dev');
insert into public.connected_accounts (workspace_id, ig_user_id, username) select workspace_id, 'IG', 'conta' from public.workspace_members;
insert into public.contacts (workspace_id, account_id, ig_scoped_id, username) select workspace_id, id, 'SEG', 'seg' from public.connected_accounts;
insert into public.automations (workspace_id, name) select workspace_id, 'A' from public.workspace_members;

do $$ begin
  assert (select test_mode from public.automations), 'automação nova começa em modo de teste';
end $$;

-- Eventos: dois processados e um ainda não
insert into public.webhook_events (workspace_id, account_ig_id, source, event_key, field, kind, payload, occurred_at, status)
select workspace_id, 'IG', 'webhook', k, 'comments', 'comentario', '{}', now(), s::public.event_status
from public.workspace_members, (values ('e1','processed'), ('e2','processed'), ('e3','received')) v(k, s);

do $$ declare n int; begin
  set role service_role;
  select count(*) into n from public.claim_events_for_dispatch(10);
  assert n = 2, 'pega só eventos processados';
  select count(*) into n from public.claim_events_for_dispatch(10);
  assert n = 0, 'não pega de novo';
  reset role;
end $$;

-- Execuções: uma vencida, uma no futuro, uma travada por queda
insert into public.automation_executions (workspace_id, automation_id, automation_version, contact_id, status, resume_at, waiting_for, locked_until, trigger_event_id)
select a.workspace_id, a.id, 1, c.id, s::public.execution_status, r, w, l, ev.id
from public.automations a, public.contacts c,
     (values ('waiting', now() - interval '1 min', 'timer', null::timestamptz, 'e1'),
             ('waiting', now() + interval '1 hour', 'timer', null, 'e2'),
             ('running', null, null, now() - interval '1 min', 'e3')) v(s, r, w, l, k)
join public.webhook_events ev on ev.event_key = v.k;

do $$ declare n int; begin
  set role service_role;
  select count(*) into n from public.claim_due_executions(10);
  assert n = 1, 'só a vencida';
  reset role;
  assert (select count(*) from public.automation_executions where status = 'failed' and error like 'Interrompida%') = 1, 'travada vira falha';
  assert (select count(*) from public.automation_executions where status = 'running' and locked_until > now()) = 1, 'vencida travada para quem pegou';
end $$;

-- Espera de resposta: só uma retomada
update public.automation_executions set status = 'waiting', waiting_for = 'reply' where resume_at > now();
do $$ declare n int; c uuid := (select id from public.contacts); begin
  set role service_role;
  select count(*) into n from public.claim_waiting_reply(c);
  assert n = 1, 'retoma a execução que espera resposta';
  select count(*) into n from public.claim_waiting_reply(c);
  assert n = 0, 'segunda retomada simultânea não pega';
  reset role;
end $$;

-- Resposta privada única por comentário
insert into public.comment_private_replies (comment_id, workspace_id) select 'C1', workspace_id from public.workspace_members;
do $$ begin
  insert into public.comment_private_replies (comment_id, workspace_id) select 'C1', workspace_id from public.workspace_members;
  raise exception 'FALHA: duas respostas privadas para o mesmo comentário';
exception when unique_violation then null;
end $$;

-- Usuário logado não chama as funções do motor nem lê a tabela de respostas privadas
set role authenticated;
set request.jwt.claim.sub = '00000000-0000-0000-0000-00000000000a';
do $$ begin
  perform public.claim_events_for_dispatch(1);
  raise exception 'FALHA: usuário chamou o motor';
exception when insufficient_privilege then null;
end $$;
do $$ begin
  perform * from public.comment_private_replies;
  raise exception 'FALHA: usuário leu respostas privadas';
exception when insufficient_privilege then null;
end $$;
reset role;

-- Atividade da equipe: assumir ou mandar mensagem registra o momento
insert into public.conversations (workspace_id, account_id, contact_id)
select c.workspace_id, c.account_id, c.id from public.contacts c;
do $$ begin
  assert (select last_team_activity_at from public.conversations) is null, 'começa sem atividade da equipe';
  update public.conversations set handler = 'human';
  assert (select last_team_activity_at from public.conversations) is not null, 'assumir registra atividade';
  update public.conversations set last_team_activity_at = '2026-01-01', handler = 'automation';
  update public.conversations set automation_paused = true;
  assert (select last_team_activity_at from public.conversations) > '2026-01-01', 'pausar registra atividade';
  update public.conversations set last_team_activity_at = '2026-01-01';
  insert into public.messages (workspace_id, conversation_id, direction, sender_type, text, sent_at)
  select workspace_id, id, 'outbound', 'automation', 'robô', '2026-06-01' from public.conversations;
  assert (select last_team_activity_at from public.conversations) = '2026-01-01', 'mensagem da automação não conta como equipe';
  insert into public.messages (workspace_id, conversation_id, direction, sender_type, text, sent_at)
  select workspace_id, id, 'outbound', 'human', 'pessoa', '2026-06-02' from public.conversations;
  assert (select last_team_activity_at from public.conversations) = '2026-06-02', 'mensagem da equipe registra atividade';
end $$;

\o

-- ---------------------------------------------------------------------------
-- Limite da Meta: pausa crescente, zeragem e fila na ordem de chegada.
-- ---------------------------------------------------------------------------
\o /dev/null
do $$
declare acc uuid; u1 timestamptz; u2 timestamptz; u3 timestamptz; u5 timestamptz; meta timestamptz;
begin
  select id into acc from public.connected_accounts limit 1;
  update public.connected_accounts set rate_limit_streak = 0, rate_limited_until = null where id = acc;
  u1 := public.mark_rate_limited(acc, 0, 'limite');
  u2 := public.mark_rate_limited(acc, 0, 'limite');
  u3 := public.mark_rate_limited(acc, 0, 'limite');
  perform public.mark_rate_limited(acc, 0, 'limite');
  u5 := public.mark_rate_limited(acc, 0, 'limite');
  assert round(extract(epoch from u1 - now()) / 60) = 15, 'primeira pausa 15 min';
  assert round(extract(epoch from u2 - now()) / 60) = 30, 'segunda 30 min';
  assert round(extract(epoch from u3 - now()) / 60) = 60, 'terceira 60 min';
  assert round(extract(epoch from u5 - now()) / 60) = 120, 'teto de 120 min';
  meta := public.mark_rate_limited(acc, 300, 'limite');
  assert round(extract(epoch from meta - now()) / 60) = 300, 'respeita o tempo pedido pela Meta';
  perform public.clear_rate_limit(acc);
  assert (select rate_limit_streak = 0 and rate_limited_until is null from public.connected_accounts where id = acc), 'zera a sequência';
  assert not exists (select 1 from public.audit_logs where entity = 'connected_accounts' and metadata ? 'rate_limit_streak'), 'fora da auditoria';
end $$;

do $$
declare ids text[];
begin
  update public.automation_executions set status = 'completed';
  insert into public.automation_executions (workspace_id, automation_id, automation_version, account_id, contact_id, status, waiting_for, resume_at, started_at, current_node_key)
  select a.workspace_id, a.id, 1, (select id from public.connected_accounts limit 1), (select id from public.contacts limit 1),
         'waiting', 'timer', '2020-01-01', v.s, v.k
    from public.automations a, (values (timestamptz '2020-01-01 10:02', 'segundo'), ('2020-01-01 10:01', 'primeiro'), ('2020-01-01 10:03', 'terceiro')) v(s, k)
   limit 3;
  select array_agg(current_node_key) into ids from (select current_node_key from public.claim_due_executions(10)) x;
  assert ids = array['primeiro', 'segundo', 'terceiro'], 'fila na ordem de chegada: ' || ids::text;
end $$;
\o
\echo 'Motor (banco): todos os testes passaram'
