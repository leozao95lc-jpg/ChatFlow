-- Testes: links rastreados, clique e relatório por publicação/automação.
\set ON_ERROR_STOP 1
set client_min_messages = warning;
\o /dev/null

insert into auth.users (id, email) values
  ('00000000-0000-0000-0000-00000000000a', 'dona@teste.dev'),
  ('00000000-0000-0000-0000-00000000000b', 'outra@teste.dev');
insert into public.connected_accounts (workspace_id, ig_user_id, username)
select workspace_id, 'IG', 'conta' from public.workspace_members where user_id = '00000000-0000-0000-0000-00000000000a';
insert into public.contacts (workspace_id, account_id, ig_scoped_id, username)
select workspace_id, id, u, u from public.connected_accounts, unnest(array['P1', 'P2', 'P3']) u;
insert into public.automations (workspace_id, name) select workspace_id, 'QUERO' from public.connected_accounts;

-- 3 comentários no post M1 (2 pediram), 1 no M2 (pediu).
insert into public.webhook_events (workspace_id, account_ig_id, source, event_key, field, kind, sender_ig_id, is_echo, payload, occurred_at, status)
select a.workspace_id, 'IG', 'webhook', 'c' || v.i, 'comments', 'comentario', 'P' || v.i, false,
       jsonb_build_object('raw', jsonb_build_object('value', jsonb_build_object('media', jsonb_build_object('id', v.m)))), now(), 'processed'
  from public.connected_accounts a, (values (1, 'M1'), (2, 'M1'), (3, 'M1'), (4, 'M2')) v(i, m);
insert into public.automation_executions (workspace_id, automation_id, automation_version, contact_id, status, context)
select c.workspace_id, a.id, 1, c.id, v.st::public.execution_status, jsonb_build_object('mediaId', v.m)
  from public.automations a, (values ('P1', 'M1', 'completed'), ('P2', 'M1', 'completed'), ('P3', 'M2', 'failed'), ('P3', 'M1', 'skipped')) v(p, m, st)
  join public.contacts c on c.ig_scoped_id = v.p;
insert into public.tracked_links (code, workspace_id, automation_id, contact_id, media_id, target_url, sent_at)
select v.code, c.workspace_id, a.id, c.id, 'M1', 'https://destino.com', v.sent
  from public.automations a, (values ('AAAAAAAAA1', 'P1', now()), ('AAAAAAAAA2', 'P2', now()), ('AAAAAAAAA3', 'P3', null::timestamptz)) v(code, p, sent)
  join public.contacts c on c.ig_scoped_id = v.p;

-- Cliques: pessoa 2x no mesmo link (conta 1 pessoa), robô não conta.
set role service_role;
do $$ begin
  assert public.register_click('AAAAAAAAA1') = 'https://destino.com', 'devolve o destino';
  perform public.register_click('AAAAAAAAA1');
  perform public.register_click('AAAAAAAAA2', false);
  assert public.register_click('ZZZZZZZZZZ') is null, 'código inexistente';
  assert public.register_click('x'' or 1=1') is null, 'código malformado';
end $$;
reset role;

do $$ begin
  assert (select click_count from public.tracked_links where code = 'AAAAAAAAA1') = 2, 'conta cliques';
  assert (select click_count from public.tracked_links where code = 'AAAAAAAAA2') = 0, 'robô não conta';
end $$;

-- Relatório visto pela dona.
set role authenticated;
set request.jwt.claim.sub = '00000000-0000-0000-0000-00000000000a';
do $$
declare ws uuid := (select workspace_id from public.connected_accounts limit 1); r record;
begin
  select * into r from public.media_report(ws, 30) where media_id = 'M1';
  assert r.comments = 3 and r.requests = 2, format('M1 comentários/pedidos: %s/%s', r.comments, r.requests);
  assert r.sent = 2 and r.tracked = 2 and r.clicked = 1, format('M1 enviados/rastreados/cliques: %s/%s/%s (link não enviado não conta)', r.sent, r.tracked, r.clicked);
  assert (select requests from public.media_report(ws, 30) where media_id = 'M2') = 1, 'M2 pedido com falha conta como pedido';
  select * into r from public.automation_report(ws, 30);
  assert r.requests = 3 and r.sent = 2 and r.clicked = 1 and r.failed = 1, format('automação: %s', r);
end $$;

-- Outra pessoa (outro espaço de trabalho) não vê nada.
set request.jwt.claim.sub = '00000000-0000-0000-0000-00000000000b';
do $$
declare ws uuid := (select workspace_id from public.workspace_members where user_id = '00000000-0000-0000-0000-00000000000a');
begin
  assert not exists (select 1 from public.media_report(ws, 30)), 'RLS: relatório de outro espaço vem vazio';
  assert not exists (select 1 from public.tracked_links), 'RLS: links de outro espaço invisíveis';
  begin
    perform public.register_click('AAAAAAAAA1');
    assert false, 'usuário logado não registra clique direto';
  exception when insufficient_privilege then null;
  end;
end $$;
reset role;
reset request.jwt.claim.sub;

-- Exclusão de dados do contato apaga os links dele.
do $$ begin
  delete from public.contacts where ig_scoped_id = 'P1';
  assert not exists (select 1 from public.tracked_links where code = 'AAAAAAAAA1'), 'LGPD: links do contato apagados';
end $$;
\o
\echo 'Links e relatórios: todos os testes passaram'
