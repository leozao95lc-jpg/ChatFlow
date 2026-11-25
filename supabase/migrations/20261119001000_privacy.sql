-- ChatFlow — Fase 8: privacidade (LGPD / RGPD).
--
-- 1. delete_contact_data: apaga TUDO de um contato (ficha, etiquetas, conversas,
--    mensagens, execuções e os eventos brutos recebidos da Meta, que também
--    guardam texto e identificadores). Fica só um registro de auditoria SEM
--    dados pessoais. Somente proprietário ou administrador.
-- 2. disconnect_account: apaga o token da conta e marca como revogada.

create or replace function public.delete_contact_data(p_contact uuid) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  ct public.contacts%rowtype;
  acc_ig text;
  n_events integer;
  n_messages integer;
  n_executions integer;
begin
  select * into ct from public.contacts where id = p_contact;
  if ct.id is null then
    raise exception 'Contato não encontrado.' using errcode = 'P0002';
  end if;
  if not public.has_role(ct.workspace_id, array['owner', 'admin']::public.member_role[]) then
    raise exception 'Somente proprietário ou administrador pode excluir dados de contatos.' using errcode = '42501';
  end if;

  select ig_user_id into acc_ig from public.connected_accounts where id = ct.account_id;

  -- Eventos brutos: os já ligados ao contato e os da mesma pessoa ainda não ligados
  -- (recebidos dela ou ecos de mensagens enviadas a ela).
  delete from public.webhook_events e
   where e.workspace_id = ct.workspace_id
     and (e.contact_id = ct.id
          or (e.account_ig_id = acc_ig
              and (e.sender_ig_id = ct.ig_scoped_id or e.payload ->> 'recipient_ig_id' = ct.ig_scoped_id)));
  get diagnostics n_events = row_count;

  select count(*) into n_messages
    from public.messages m join public.conversations c on c.id = m.conversation_id
   where c.contact_id = ct.id;
  select count(*) into n_executions from public.automation_executions where contact_id = ct.id;

  -- Cascata: etiquetas, conversas → mensagens, execuções → passos.
  delete from public.contacts where id = ct.id;

  insert into public.audit_logs (workspace_id, actor_id, action, entity, entity_id, metadata)
  values (ct.workspace_id, (select auth.uid()), 'delete', 'contact_data', ct.id::text,
          jsonb_build_object('mensagens', n_messages, 'eventos', n_events, 'execucoes', n_executions));

  return jsonb_build_object('messages', n_messages, 'events', n_events, 'executions', n_executions);
end $$;

revoke all on function public.delete_contact_data(uuid) from public, anon;
grant execute on function public.delete_contact_data(uuid) to authenticated;

create or replace function public.disconnect_account(p_account uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare
  ws uuid;
begin
  select workspace_id into ws from public.connected_accounts where id = p_account;
  if ws is null then
    raise exception 'Conta não encontrada.' using errcode = 'P0002';
  end if;
  if not public.has_role(ws, array['owner', 'admin']::public.member_role[]) then
    raise exception 'Somente proprietário ou administrador pode desconectar a conta.' using errcode = '42501';
  end if;
  delete from public.account_credentials where account_id = p_account;
  update public.connected_accounts set status = 'revoked', last_error = 'Desconectada no ChatFlow.' where id = p_account;
end $$;

revoke all on function public.disconnect_account(uuid) from public, anon;
grant execute on function public.disconnect_account(uuid) to authenticated;
