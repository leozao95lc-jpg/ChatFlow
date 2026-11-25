-- ChatFlow — conversa com a equipe volta sozinha para a automação após 24 h (Fase 5)
--
-- last_team_activity_at = último momento em que a equipe agiu na conversa:
-- assumiu/pausou a automação ou enviou mensagem (pelo ChatFlow ou pelo app do Instagram).
-- O motor considera a conversa "com a equipe" só nas 24 h seguintes; depois disso
-- ela volta para a automação no próximo gatilho.

alter table public.conversations add column last_team_activity_at timestamptz;

create function public.touch_team_activity_on_conversation() returns trigger
language plpgsql set search_path = '' as $$
begin
  if (new.handler = 'human' and old.handler is distinct from 'human')
     or (new.automation_paused and not old.automation_paused) then
    new.last_team_activity_at := now();
  end if;
  return new;
end $$;

create trigger touch_team_activity before update on public.conversations
  for each row execute function public.touch_team_activity_on_conversation();

create function public.touch_team_activity_on_message() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if new.sender_type = 'human' then
    update public.conversations
       set last_team_activity_at = greatest(coalesce(last_team_activity_at, new.sent_at), new.sent_at)
     where id = new.conversation_id;
  end if;
  return new;
end $$;

create trigger touch_team_activity after insert on public.messages
  for each row execute function public.touch_team_activity_on_message();

-- Conversas que já estão com a equipe: usa a última mensagem da equipe (ou a última atualização).
update public.conversations c
   set last_team_activity_at = coalesce(
     (select max(m.sent_at) from public.messages m where m.conversation_id = c.id and m.sender_type = 'human'),
     c.updated_at)
 where c.handler = 'human' or c.automation_paused;
