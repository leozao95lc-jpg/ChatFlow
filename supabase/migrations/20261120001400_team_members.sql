-- ChatFlow — adicionar pessoas à equipe.
--
-- Antes: todo usuário novo ganhava um espaço de trabalho próprio e vazio, então
-- quem era criado no painel do Supabase não via nada da equipe.
-- Agora: se o usuário foi criado pelo ChatFlow (Configurações → Equipe), ele entra
-- direto no espaço de trabalho de quem convidou, com o papel escolhido.
--
-- O convite vai em raw_app_meta_data, que só o servidor (chave de serviço) grava;
-- o próprio usuário não consegue forjar (diferente de raw_user_meta_data).

create or replace function public.handle_new_user() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  ws uuid;
  invited_ws uuid;
  invited_role public.member_role;
begin
  insert into public.profiles (id, email, full_name)
  values (new.id, new.email, nullif(new.raw_user_meta_data ->> 'full_name', ''));

  begin
    invited_ws := (new.raw_app_meta_data ->> 'chatflow_workspace')::uuid;
    invited_role := coalesce((new.raw_app_meta_data ->> 'chatflow_role')::public.member_role, 'agent');
  exception when others then
    invited_ws := null;
  end;

  if invited_ws is not null and exists (select 1 from public.workspaces w where w.id = invited_ws) then
    -- Convite nunca cria proprietário: no máximo administrador.
    insert into public.workspace_members (workspace_id, user_id, role)
    values (invited_ws, new.id, case when invited_role = 'owner' then 'admin' else invited_role end);
    return new;
  end if;

  insert into public.workspaces (name) values ('Meu espaço de trabalho') returning id into ws;
  insert into public.workspace_members (workspace_id, user_id, role) values (ws, new.id, 'owner');
  insert into public.ai_settings (workspace_id) values (ws);
  return new;
end $$;
