-- Testes de isolamento e permissões. Rodar depois do stub e das migrations.
-- Cada bloco falha com exception se a regra não for cumprida.
\set ON_ERROR_STOP 1
set client_min_messages = warning;

-- Dois usuários, cada um ganha o próprio workspace pelo gatilho de cadastro.
insert into auth.users (id, email, raw_user_meta_data) values
  ('00000000-0000-0000-0000-00000000000a', 'ana@teste.dev', '{"full_name":"Ana"}'),
  ('00000000-0000-0000-0000-00000000000b', 'bia@teste.dev', '{}');

create temp table ids as
select
  (select workspace_id from public.workspace_members where user_id = '00000000-0000-0000-0000-00000000000a') as ws_a,
  (select workspace_id from public.workspace_members where user_id = '00000000-0000-0000-0000-00000000000b') as ws_b;
grant select on ids to authenticated, service_role, anon;

do $$ begin
  assert (select count(*) from public.workspaces) = 2, 'cadastro deveria criar 2 workspaces';
  assert (select count(*) from public.ai_settings) = 2, 'cadastro deveria criar ai_settings';
  assert (select full_name from public.profiles where email = 'ana@teste.dev') = 'Ana', 'nome do cadastro';
  assert (select role from public.workspace_members where user_id = '00000000-0000-0000-0000-00000000000a') = 'owner';
end $$;

-- Backend (service role) conecta uma conta em cada workspace e grava token e evento.
set role service_role;
insert into public.connected_accounts (workspace_id, ig_user_id, username)
select ws_a, '111', 'conta_a' from ids union all select ws_b, '222', 'conta_b' from ids;
insert into public.account_credentials (account_id, token_encrypted)
select id, 'v1:cifrado' from public.connected_accounts;
insert into public.contacts (workspace_id, account_id, ig_scoped_id, username)
select workspace_id, id, 'seg-' || ig_user_id, 'seguidor_' || ig_user_id from public.connected_accounts;
insert into public.webhook_events (workspace_id, account_ig_id, source, event_key, field, kind, payload, occurred_at)
select workspace_id, ig_user_id, 'webhook', 'comments:' || ig_user_id, 'comments', 'comentario', '{}', now()
from public.connected_accounts;
reset role;

-- ---------- Usuária A ----------
set role authenticated;
set request.jwt.claim.sub = '00000000-0000-0000-0000-00000000000a';

do $$ begin
  assert (select count(*) from public.workspaces) = 1, 'A deve ver só o próprio workspace';
  assert (select count(*) from public.connected_accounts) = 1, 'A deve ver só a própria conta';
  assert (select count(*) from public.contacts) = 1, 'A deve ver só os próprios contatos';
  assert (select count(*) from public.webhook_events) = 1, 'A deve ver só os próprios eventos';
  assert (select count(*) from public.profiles) = 1, 'A não deve ver o perfil de B';
end $$;

-- Tokens: inacessíveis mesmo para a dona da conta.
do $$ begin
  perform * from public.account_credentials;
  raise exception 'FALHA: A conseguiu ler account_credentials';
exception when insufficient_privilege then null;
end $$;

-- Não grava em workspace alheio.
do $$ begin
  insert into public.tags (workspace_id, name) select ws_b, 'invasão' from ids;
  raise exception 'FALHA: A gravou tag no workspace de B';
exception when insufficient_privilege then null;
end $$;

-- Não liga conversa do próprio workspace a contato de outro (FK composta).
do $$ begin
  insert into public.conversations (workspace_id, account_id, contact_id)
  select i.ws_a, (select id from public.connected_accounts), (
    select c.id from public.contacts c limit 0
  ) from ids i;
  raise exception 'FALHA: conversa sem contato foi aceita';
exception when not_null_violation then null;
end $$;

-- Grava normalmente no próprio workspace.
insert into public.tags (workspace_id, name) select ws_a, 'lead' from ids;
do $$ begin
  insert into public.tags (workspace_id, name) select ws_a, 'LEAD' from ids;
  raise exception 'FALHA: etiqueta duplicada (maiúsculas) aceita';
exception when unique_violation then null;
end $$;

-- Não cria eventos nem contas pelo navegador.
do $$ begin
  insert into public.webhook_events (workspace_id, account_ig_id, source, event_key, field, kind, payload, occurred_at)
  select ws_a, '111', 'webhook', 'forjado', 'comments', 'comentario', '{}', now() from ids;
  raise exception 'FALHA: A forjou um evento';
exception when insufficient_privilege then null;
end $$;
do $$ begin
  insert into public.connected_accounts (workspace_id, ig_user_id) select ws_a, '999' from ids;
  raise exception 'FALHA: A criou conta conectada pelo navegador';
exception when insufficient_privilege then null;
end $$;

-- Não pode deixar o workspace sem owner.
do $$ begin
  delete from public.workspace_members where user_id = '00000000-0000-0000-0000-00000000000a';
  raise exception 'FALHA: último owner removido';
exception when raise_exception then
  if sqlerrm not like '%pelo menos um owner%' then raise; end if;
end $$;

-- Dashboard do próprio workspace funciona; do alheio vem zerado.
do $$
declare mine jsonb; other jsonb;
begin
  select public.dashboard_metrics(ws_a, 7) into mine from ids;
  select public.dashboard_metrics(ws_b, 7) into other from ids;
  assert (mine ->> 'total_contacts')::int = 1, 'dashboard próprio';
  assert jsonb_array_length(mine -> 'by_day') = 7, 'série de 7 dias';
  assert (other ->> 'total_contacts')::int = 0, 'dashboard alheio deveria vir zerado';
end $$;

-- Auditoria: mudança de status da conta é registrada com o autor.
update public.connected_accounts set status = 'revoked';
do $$ begin
  assert exists (
    select 1 from public.audit_logs
    where entity = 'connected_accounts' and action = 'update'
      and actor_id = '00000000-0000-0000-0000-00000000000a' and metadata ->> 'status' = 'revoked'
  ), 'auditoria da revogação';
end $$;

-- Erros da consulta periódica (a cada minuto) não poluem a auditoria.
do $$
declare before int := (select count(*) from public.audit_logs);
begin
  update public.connected_accounts set last_error = 'fetch failed', last_polled_at = now();
  assert (select count(*) from public.audit_logs) = before, 'last_error/last_polled_at não devem ser auditados';
end $$;

-- ---------- Anônimo ----------
reset role;
set role anon;
reset request.jwt.claim.sub;
do $$ begin
  perform * from public.contacts;
  raise exception 'FALHA: anônimo leu contatos';
exception when insufficient_privilege then null;
end $$;

-- ---------- Exclusão (LGPD) ----------
reset role;
delete from public.workspaces where id = (select ws_b from ids);
do $$ begin
  assert (select count(*) from public.connected_accounts) = 1, 'conta de B apagada em cascata';
  assert (select count(*) from public.account_credentials) = 1, 'token de B apagado em cascata';
  assert (select count(*) from public.webhook_events where account_ig_id = '222') = 0, 'eventos de B apagados';
end $$;

\echo 'RLS: todos os testes passaram'
