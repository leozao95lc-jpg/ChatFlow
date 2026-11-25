-- Testes de privacidade: exclusão de dados de um contato e desconexão da conta.
\set ON_ERROR_STOP 1
set client_min_messages = warning;
\o /dev/null

insert into auth.users (id, email) values
  ('00000000-0000-0000-0000-00000000000a', 'dona@teste.dev'),
  ('00000000-0000-0000-0000-00000000000b', 'atendente@teste.dev');
-- O segundo usuário também entra como atendente no workspace da primeira.
insert into public.workspace_members (workspace_id, user_id, role)
select workspace_id, '00000000-0000-0000-0000-00000000000b', 'agent' from public.workspace_members
 where user_id = '00000000-0000-0000-0000-00000000000a';

insert into public.connected_accounts (workspace_id, ig_user_id, username)
select workspace_id, 'IG', 'conta' from public.workspace_members where user_id = '00000000-0000-0000-0000-00000000000a';
insert into public.account_credentials (account_id, token_encrypted) select id, 'v1:x:y:z' from public.connected_accounts;
insert into public.contacts (workspace_id, account_id, ig_scoped_id, username)
select workspace_id, id, u, u from public.connected_accounts, unnest(array['APAGAR', 'MANTER']) u;
insert into public.conversations (workspace_id, account_id, contact_id) select workspace_id, account_id, id from public.contacts;
insert into public.messages (workspace_id, conversation_id, direction, sender_type, text, sent_at)
select workspace_id, id, 'inbound', 'contact', 'texto pessoal', now() from public.conversations;
insert into public.tags (workspace_id, name) select workspace_id, 'lead' from public.connected_accounts;
insert into public.contact_tags (contact_id, tag_id, workspace_id)
select c.id, t.id, c.workspace_id from public.contacts c, public.tags t;
insert into public.automations (workspace_id, name) select workspace_id, 'A' from public.connected_accounts;
insert into public.automation_executions (workspace_id, automation_id, automation_version, contact_id, status)
select c.workspace_id, a.id, 1, c.id, 'completed' from public.contacts c, public.automations a;
-- Eventos: ligado ao contato, recebido dele sem ligação, eco enviado a ele, e um do outro contato.
insert into public.webhook_events (workspace_id, account_ig_id, source, event_key, field, kind, sender_ig_id, is_echo, payload, occurred_at, status, contact_id)
select a.workspace_id, 'IG', 'webhook', v.k, 'messages', 'mensagem', v.s, v.echo, v.p::jsonb, now(), 'processed',
       (select id from public.contacts where ig_scoped_id = v.link)
from public.connected_accounts a,
     (values ('ev-ligado', 'APAGAR', false, '{}', 'APAGAR'),
             ('ev-solto', 'APAGAR', false, '{}', null),
             ('ev-eco', 'IG', true, '{"recipient_ig_id":"APAGAR"}', null),
             ('ev-outro', 'MANTER', false, '{}', 'MANTER')) v(k, s, echo, p, link);

-- Atendente não pode excluir dados.
set role authenticated;
set request.jwt.claim.sub = '00000000-0000-0000-0000-00000000000b';
do $$ begin
  begin
    perform public.delete_contact_data((select id from public.contacts where ig_scoped_id = 'APAGAR'));
    assert false, 'atendente não pode excluir';
  exception when insufficient_privilege then null;
  end;
  begin
    perform public.disconnect_account((select id from public.connected_accounts));
    assert false, 'atendente não pode desconectar';
  exception when insufficient_privilege then null;
  end;
end $$;

-- Proprietária exclui.
set request.jwt.claim.sub = '00000000-0000-0000-0000-00000000000a';
do $$ declare r jsonb; begin
  r := public.delete_contact_data((select id from public.contacts where ig_scoped_id = 'APAGAR'));
  assert (r ->> 'events')::int = 3, 'apaga os 3 eventos da pessoa: ' || r::text;
  assert (r ->> 'messages')::int = 1 and (r ->> 'executions')::int = 1, 'conta mensagens e execuções: ' || r::text;
end $$;
reset role;
reset request.jwt.claim.sub;

do $$ begin
  assert not exists (select 1 from public.contacts where ig_scoped_id = 'APAGAR'), 'contato apagado';
  assert (select count(*) from public.conversations) = 1, 'só sobra a conversa do outro contato';
  assert (select count(*) from public.messages) = 1, 'só sobra a mensagem do outro contato';
  assert (select count(*) from public.contact_tags) = 1, 'etiquetas do contato apagadas';
  assert (select count(*) from public.automation_executions) = 1, 'execuções do contato apagadas';
  assert (select array_agg(event_key) from public.webhook_events) = array['ev-outro'], 'só sobra o evento do outro contato';
  assert exists (select 1 from public.audit_logs where entity = 'contact_data'), 'exclusão registrada na auditoria';
  assert not exists (select 1 from public.audit_logs where entity = 'contact_data' and metadata::text ilike '%APAGAR%'),
    'auditoria sem dados pessoais';
end $$;

-- Desconectar: apaga o token e marca revogada.
set role authenticated;
set request.jwt.claim.sub = '00000000-0000-0000-0000-00000000000a';
select public.disconnect_account((select id from public.connected_accounts));
reset role;
reset request.jwt.claim.sub;
do $$ begin
  assert not exists (select 1 from public.account_credentials), 'token apagado';
  assert (select status from public.connected_accounts) = 'revoked', 'conta revogada';
end $$;

\o
\echo 'Privacidade: todos os testes passaram'
