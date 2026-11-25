-- ChatFlow — permissões explícitas e correção de usuários sem workspace (Fase 2)
--
-- 1. Permissões: as migrations anteriores contavam com as permissões padrão que o
--    Supabase dava ao papel "authenticated" em tabelas novas. Projetos recentes podem
--    vir sem elas. Aqui ficam explícitas; o RLS continua decidindo quais LINHAS cada
--    usuário vê. Idempotente: rodar em projeto que já tinha as permissões não muda nada.
-- 2. Usuários criados antes das migrations não passaram pelo gatilho de cadastro e
--    ficaram sem perfil/workspace. Aqui eles ganham os dois.

grant usage on schema public to authenticated, service_role;

grant select, insert, update, delete on all tables in schema public to authenticated;
grant all on all tables in schema public to service_role;
grant usage, select on all sequences in schema public to authenticated, service_role;

-- Barreiras mantidas: tokens só para o backend; anônimo sem acesso a nada.
revoke all on public.account_credentials from anon, authenticated;
revoke all on all tables in schema public from anon;

-- Tabelas criadas por migrations futuras recebem o mesmo tratamento.
alter default privileges in schema public grant select, insert, update, delete on tables to authenticated;
alter default privileges in schema public grant all on tables to service_role;
alter default privileges in schema public grant usage, select on sequences to authenticated, service_role;

-- Usuários existentes sem perfil ou sem workspace
do $$
declare
  u record;
  ws uuid;
begin
  for u in
    select au.id, au.email, au.raw_user_meta_data
    from auth.users au
    where not exists (select 1 from public.workspace_members m where m.user_id = au.id)
  loop
    insert into public.profiles (id, email, full_name)
    values (u.id, u.email, nullif(u.raw_user_meta_data ->> 'full_name', ''))
    on conflict (id) do nothing;

    insert into public.workspaces (name) values ('Meu espaço de trabalho') returning id into ws;
    insert into public.workspace_members (workspace_id, user_id, role) values (ws, u.id, 'owner');
    insert into public.ai_settings (workspace_id) values (ws);
  end loop;
end $$;
