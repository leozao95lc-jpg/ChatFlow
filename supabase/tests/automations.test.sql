-- Testes do rascunho, publicação e versões de automações.
\set ON_ERROR_STOP 1
set client_min_messages = warning;
\o /dev/null

insert into auth.users (id, email) values
  ('00000000-0000-0000-0000-00000000000a', 'ana@teste.dev'),
  ('00000000-0000-0000-0000-00000000000b', 'bia@teste.dev');

set role authenticated;
set request.jwt.claim.sub = '00000000-0000-0000-0000-00000000000a';

insert into public.automations (workspace_id, name)
select workspace_id, 'Comentário QUERO' from public.workspace_members where user_id = '00000000-0000-0000-0000-00000000000a';

create temp table a as select id from public.automations;

-- Salvar rascunho
select public.save_automation_graph(
  (select id from a), 'Comentário QUERO → link',
  '[{"key":"t","type":"trigger","config":{"event":"comment"},"x":0,"y":0},
    {"key":"k","type":"keyword","config":{"keywords":["quero"]},"x":0,"y":100},
    {"key":"m","type":"message","config":{"text":"Oi"},"x":0,"y":200}]',
  '[{"source":"t","target":"k"},{"source":"k","target":"m","handle":"match"}]',
  'comment', '{"event":"comment"}', null);

do $$ begin
  assert (select count(*) from public.automation_nodes) = 3, 'nós salvos';
  assert (select count(*) from public.automation_edges) = 2, 'conexões salvas';
  assert (select name from public.automations) = 'Comentário QUERO → link', 'nome salvo';
end $$;

-- Não pode ativar sem versão publicada
do $$ begin
  update public.automations set status = 'active';
  raise exception 'FALHA: ativou sem versão publicada';
exception when check_violation then null;
end $$;

-- Publicar cria a versão 1 com a foto do grafo
do $$ declare v int; begin
  v := public.publish_automation((select id from a));
  assert v = 1, 'versão 1';
  assert (select status::text from public.automations) = 'active', 'ativa';
  assert (select jsonb_array_length(graph -> 'nodes') from public.automation_versions) = 3, 'foto com 3 nós';
  assert (select published_by from public.automation_versions) = '00000000-0000-0000-0000-00000000000a', 'autor';
end $$;

-- Editar o rascunho depois de publicar não muda a versão publicada
select public.save_automation_graph((select id from a), 'Comentário QUERO → link', '[{"key":"t","type":"trigger","config":{}}]', '[]', 'comment', '{}', null);
do $$ begin
  assert (select count(*) from public.automation_nodes) = 1, 'rascunho trocado';
  assert (select jsonb_array_length(graph -> 'nodes') from public.automation_versions where version = 1) = 3, 'versão 1 intacta';
  assert public.publish_automation((select id from a)) = 2, 'segunda publicação = versão 2';
end $$;

-- Versões são imutáveis
do $$ begin
  update public.automation_versions set graph = '{}' where version = 1;
  assert (select graph <> '{}'::jsonb from public.automation_versions where version = 1), 'FALHA: versão alterada';
end $$;
do $$ begin
  delete from public.automation_versions;
  assert (select count(*) from public.automation_versions) = 2, 'FALHA: versão apagada';
end $$;

-- Conexão para nó inexistente é recusada (e nada do salvamento fica pela metade)
do $$ begin
  perform public.save_automation_graph((select id from a), 'x', '[{"key":"t","type":"trigger","config":{}}]',
    '[{"source":"t","target":"fantasma"}]', 'comment', '{}', null);
  raise exception 'FALHA: aceitou conexão para nó inexistente';
exception when foreign_key_violation then null;
end $$;
do $$ begin
  assert (select count(*) from public.automation_nodes) = 1 and (select name from public.automations) = 'Comentário QUERO → link',
    'falha não deixou rascunho pela metade';
end $$;

-- Outra pessoa (outro workspace) não salva nem publica
set request.jwt.claim.sub = '00000000-0000-0000-0000-00000000000b';
do $$ begin
  perform public.save_automation_graph((select id from a), 'invasão', '[]', '[]', 'comment', '{}', null);
  raise exception 'FALHA: outro workspace salvou';
exception when sqlstate 'P0002' then null;
end $$;
do $$ begin
  perform public.publish_automation((select id from a));
  raise exception 'FALHA: outro workspace publicou';
exception when sqlstate 'P0002' then null;
end $$;
do $$ begin
  assert (select count(*) from public.automation_versions) = 0, 'outro workspace não vê versões';
end $$;
reset role;

-- Salvar rascunho não polui a auditoria; publicar registra
do $$ begin
  assert (select count(*) from public.audit_logs where entity = 'automations' and metadata ? 'draft_updated_at') = 0, 'rascunho fora da auditoria';
  assert (select count(*) from public.audit_logs where entity = 'automations' and metadata ? 'published_version') = 2, 'publicações auditadas';
end $$;

\o
\echo 'Automações: todos os testes passaram'

-- Bloco "Várias palavras-chave" é aceito pelo banco.
\o /dev/null
do $$ begin
  perform 'router'::public.node_type;
end $$;
\o
