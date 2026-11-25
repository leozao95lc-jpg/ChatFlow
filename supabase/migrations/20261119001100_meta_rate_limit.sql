-- ChatFlow — limite de chamadas da Meta.
--
-- A consulta do Direct, os envios e as respostas usam a MESMA cota de chamadas
-- do app na Meta. Antes: consulta a cada minuto buscando de novo as conversas da
-- janela de sobreposição e, quando falhava, sem avançar, buscando cada vez MAIS
-- (efeito bola de neve), até a Meta bloquear também os envios.
--
-- rate_limited_until: pausa de chamadas à Meta para a conta (consulta e envios).
-- meta_usage_pct:     uso da cota informado pela Meta na última resposta (0–100).
-- poll_cursor:        última atualização vista de cada conversa; só busca mensagens
--                     de conversa que mudou de fato.

alter table public.connected_accounts
  add column rate_limited_until timestamptz,
  add column meta_usage_pct integer check (meta_usage_pct between 0 and 1000),
  add column poll_cursor jsonb not null default '{}'::jsonb;

-- Campos operacionais mudam a cada minuto: fora da auditoria.
create or replace function public.audit_change() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  row_data jsonb := to_jsonb(coalesce(new, old));
  ws uuid := coalesce((row_data ->> 'workspace_id')::uuid, (row_data ->> 'id')::uuid);
  changed jsonb := '{}'::jsonb;
  k text;
begin
  if tg_op = 'UPDATE' then
    for k in select jsonb_object_keys(to_jsonb(new)) loop
      if k not in ('updated_at', 'last_polled_at', 'last_error', 'draft_updated_at', 'trigger_config',
                   'rate_limited_until', 'meta_usage_pct', 'poll_cursor')
         and to_jsonb(new) -> k is distinct from to_jsonb(old) -> k then
        changed := changed || jsonb_build_object(k, to_jsonb(new) -> k);
      end if;
    end loop;
    if changed = '{}'::jsonb then return new; end if;
  end if;

  if tg_op = 'DELETE' and not exists (select 1 from public.workspaces w where w.id = ws) then
    return old;
  end if;

  insert into public.audit_logs (workspace_id, actor_id, action, entity, entity_id, metadata)
  values (
    ws, (select auth.uid()), lower(tg_op), tg_table_name,
    coalesce(row_data ->> 'id', row_data ->> 'user_id'),
    case when tg_op = 'UPDATE' then changed else '{}'::jsonb end
  );
  return coalesce(new, old);
end $$;
