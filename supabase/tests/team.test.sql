-- Testes: pessoa adicionada pela equipe entra no espaço de trabalho de quem convidou.
\set ON_ERROR_STOP 1
set client_min_messages = warning;
\o /dev/null

insert into auth.users (id, email) values ('00000000-0000-0000-0000-00000000000a', 'dona@teste.dev');

-- Convidada como atendente.
insert into auth.users (id, email, raw_app_meta_data)
select '00000000-0000-0000-0000-00000000000b', 'atendente@teste.dev',
       jsonb_build_object('chatflow_workspace', workspace_id, 'chatflow_role', 'agent')
  from public.workspace_members where user_id = '00000000-0000-0000-0000-00000000000a';

-- Tentativa de virar proprietária pelo convite: vira administradora.
insert into auth.users (id, email, raw_app_meta_data)
select '00000000-0000-0000-0000-00000000000c', 'adm@teste.dev',
       jsonb_build_object('chatflow_workspace', workspace_id, 'chatflow_role', 'owner')
  from public.workspace_members where user_id = '00000000-0000-0000-0000-00000000000a';

-- Pedido forjado em user_metadata (o usuário controla) é ignorado.
insert into auth.users (id, email, raw_user_meta_data)
select '00000000-0000-0000-0000-00000000000d', 'intrusa@teste.dev',
       jsonb_build_object('chatflow_workspace', workspace_id)
  from public.workspace_members where user_id = '00000000-0000-0000-0000-00000000000a';

-- Convite com valor inválido não quebra o cadastro.
insert into auth.users (id, email, raw_app_meta_data)
values ('00000000-0000-0000-0000-00000000000e', 'lixo@teste.dev', '{"chatflow_workspace":"não-é-uuid"}');

do $$
declare ws uuid := (select workspace_id from public.workspace_members where user_id = '00000000-0000-0000-0000-00000000000a');
begin
  assert (select count(*) from public.workspaces) = 3, 'só a dona, a intrusa e o convite inválido têm espaço próprio';
  assert (select role from public.workspace_members where user_id = '00000000-0000-0000-0000-00000000000b') = 'agent', 'atendente no espaço da dona';
  assert (select workspace_id from public.workspace_members where user_id = '00000000-0000-0000-0000-00000000000b') = ws, 'mesmo espaço';
  assert (select role from public.workspace_members where user_id = '00000000-0000-0000-0000-00000000000c') = 'admin', 'convite não cria proprietário';
  assert (select workspace_id from public.workspace_members where user_id = '00000000-0000-0000-0000-00000000000d') <> ws, 'user_metadata não dá acesso';
  assert exists (select 1 from public.profiles where id = '00000000-0000-0000-0000-00000000000e'), 'convite inválido ainda cria o perfil';
end $$;
\o
\echo 'Equipe: todos os testes passaram'
