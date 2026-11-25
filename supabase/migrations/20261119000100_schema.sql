-- ChatFlow — esquema base (Fase 2)
--
-- Isolamento: todo dado pertence a um workspace (espaço de trabalho). Um workspace
-- pode ter várias contas profissionais do Instagram conectadas e vários usuários.
-- As chaves estrangeiras compostas (id, workspace_id) impedem que uma linha de um
-- workspace aponte para uma linha de outro, mesmo que o RLS deixe passar o insert.

create extension if not exists pgcrypto;

-- ---------------------------------------------------------------------------
-- Tipos
-- ---------------------------------------------------------------------------
create type public.member_role       as enum ('owner', 'admin', 'agent');
create type public.account_status    as enum ('active', 'revoked', 'error');
create type public.contact_source    as enum ('comment', 'direct', 'story', 'manual');
create type public.contact_status    as enum ('new', 'in_progress', 'qualified', 'closed');
create type public.conversation_handler as enum ('automation', 'ai', 'human');
create type public.message_direction as enum ('inbound', 'outbound');
create type public.message_sender    as enum ('contact', 'automation', 'ai', 'human');
create type public.automation_status as enum ('draft', 'active', 'paused');
create type public.node_type as enum (
  'trigger', 'keyword', 'comment', 'message', 'question', 'button',
  'condition', 'wait', 'ai', 'tag', 'handoff', 'end'
);
create type public.execution_status  as enum ('queued', 'running', 'waiting', 'completed', 'failed', 'skipped');
create type public.event_source      as enum ('webhook', 'polling');
create type public.event_status      as enum ('received', 'processed', 'ignored', 'failed');
create type public.kb_type           as enum ('faq', 'document');
create type public.ai_autonomy       as enum ('faq_only', 'knowledge_base', 'knowledge_base_and_qualification');
create type public.ai_handoff        as enum ('when_unknown', 'on_request', 'both');

-- ---------------------------------------------------------------------------
-- Utilitário: updated_at automático
-- ---------------------------------------------------------------------------
create function public.set_updated_at() returns trigger
language plpgsql set search_path = '' as $$
begin
  new.updated_at := now();
  return new;
end $$;

-- ---------------------------------------------------------------------------
-- Workspaces, perfis e membros
-- ---------------------------------------------------------------------------
create table public.workspaces (
  id         uuid primary key default gen_random_uuid(),
  name       text not null check (length(trim(name)) between 1 and 120),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table public.profiles (
  id         uuid primary key references auth.users (id) on delete cascade,
  email      text,
  full_name  text check (full_name is null or length(full_name) <= 120),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table public.workspace_members (
  workspace_id uuid not null references public.workspaces (id) on delete cascade,
  user_id      uuid not null references public.profiles (id) on delete cascade,
  role         public.member_role not null default 'agent',
  created_at   timestamptz not null default now(),
  primary key (workspace_id, user_id)
);
create index workspace_members_user_idx on public.workspace_members (user_id);

-- ---------------------------------------------------------------------------
-- Contas do Instagram conectadas
-- ---------------------------------------------------------------------------
create table public.connected_accounts (
  id             uuid primary key default gen_random_uuid(),
  workspace_id   uuid not null references public.workspaces (id) on delete cascade,
  platform       text not null default 'instagram' check (platform = 'instagram'),
  ig_user_id     text not null unique,
  username       text,
  status         public.account_status not null default 'active',
  last_polled_at timestamptz,
  last_error     text,
  created_at     timestamptz not null default now(),
  updated_at     timestamptz not null default now(),
  unique (id, workspace_id)
);
create index connected_accounts_workspace_idx on public.connected_accounts (workspace_id);

-- Tokens ficam numa tabela separada, sem nenhuma política de RLS: só o backend
-- (service role) lê ou grava. O valor já chega criptografado (AES-256-GCM).
create table public.account_credentials (
  account_id       uuid primary key references public.connected_accounts (id) on delete cascade,
  token_encrypted  text not null,
  token_expires_at timestamptz,
  updated_at       timestamptz not null default now()
);

-- ---------------------------------------------------------------------------
-- CRM
-- ---------------------------------------------------------------------------
create table public.contacts (
  id                  uuid primary key default gen_random_uuid(),
  workspace_id        uuid not null,
  account_id          uuid not null,
  ig_scoped_id        text not null,
  username            text,
  name                text,
  source              public.contact_source not null default 'direct',
  status              public.contact_status not null default 'new',
  notes               text not null default '',
  first_seen_at       timestamptz not null default now(),
  last_interaction_at timestamptz,
  created_at          timestamptz not null default now(),
  updated_at          timestamptz not null default now(),
  unique (account_id, ig_scoped_id),
  unique (id, workspace_id),
  foreign key (account_id, workspace_id) references public.connected_accounts (id, workspace_id) on delete cascade
);
create index contacts_workspace_last_idx on public.contacts (workspace_id, last_interaction_at desc);
create index contacts_workspace_created_idx on public.contacts (workspace_id, created_at desc);
create index contacts_username_idx on public.contacts (workspace_id, lower(username));

create table public.tags (
  id           uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces (id) on delete cascade,
  name         text not null check (length(trim(name)) between 1 and 40),
  color        text not null default 'neutral',
  created_at   timestamptz not null default now(),
  unique (id, workspace_id)
);
create unique index tags_workspace_name_uidx on public.tags (workspace_id, lower(name));

create table public.contact_tags (
  contact_id   uuid not null,
  tag_id       uuid not null,
  workspace_id uuid not null,
  created_at   timestamptz not null default now(),
  primary key (contact_id, tag_id),
  foreign key (contact_id, workspace_id) references public.contacts (id, workspace_id) on delete cascade,
  foreign key (tag_id, workspace_id) references public.tags (id, workspace_id) on delete cascade
);
create index contact_tags_tag_idx on public.contact_tags (tag_id);

-- ---------------------------------------------------------------------------
-- Conversas e mensagens
-- ---------------------------------------------------------------------------
create table public.conversations (
  id                uuid primary key default gen_random_uuid(),
  workspace_id      uuid not null,
  account_id        uuid not null,
  contact_id        uuid not null,
  ig_thread_id      text,
  handler           public.conversation_handler not null default 'automation',
  automation_paused boolean not null default false,
  ai_enabled        boolean not null default true,
  assigned_to       uuid references public.profiles (id) on delete set null,
  unread_count      integer not null default 0 check (unread_count >= 0),
  last_message_at   timestamptz,
  -- Última mensagem do contato: abre a janela de 24 h para resposta.
  last_inbound_at   timestamptz,
  created_at        timestamptz not null default now(),
  updated_at        timestamptz not null default now(),
  unique (account_id, contact_id),
  unique (id, workspace_id),
  foreign key (account_id, workspace_id) references public.connected_accounts (id, workspace_id) on delete cascade,
  foreign key (contact_id, workspace_id) references public.contacts (id, workspace_id) on delete cascade
);
create index conversations_workspace_last_idx on public.conversations (workspace_id, last_message_at desc nulls last);

create table public.messages (
  id              uuid primary key default gen_random_uuid(),
  workspace_id    uuid not null,
  conversation_id uuid not null,
  ig_message_id   text,
  direction       public.message_direction not null,
  sender_type     public.message_sender not null,
  sent_by         uuid references public.profiles (id) on delete set null,
  text            text,
  payload         jsonb not null default '{}'::jsonb,
  sent_at         timestamptz not null default now(),
  created_at      timestamptz not null default now(),
  check ((direction = 'inbound') = (sender_type = 'contact')),
  foreign key (conversation_id, workspace_id) references public.conversations (id, workspace_id) on delete cascade
);
create unique index messages_ig_id_uidx on public.messages (workspace_id, ig_message_id) where ig_message_id is not null;
create index messages_conversation_idx on public.messages (conversation_id, sent_at);
create index messages_workspace_sent_idx on public.messages (workspace_id, sent_at desc);

-- ---------------------------------------------------------------------------
-- Automações
-- ---------------------------------------------------------------------------
create table public.automations (
  id             uuid primary key default gen_random_uuid(),
  workspace_id   uuid not null references public.workspaces (id) on delete cascade,
  account_id     uuid,
  name           text not null check (length(trim(name)) between 1 and 120),
  status         public.automation_status not null default 'draft',
  trigger_type   text not null default 'comment_keyword',
  trigger_config jsonb not null default '{}'::jsonb,
  version        integer not null default 1,
  created_by     uuid references public.profiles (id) on delete set null,
  created_at     timestamptz not null default now(),
  updated_at     timestamptz not null default now(),
  unique (id, workspace_id),
  foreign key (account_id, workspace_id) references public.connected_accounts (id, workspace_id) on delete cascade
);
create index automations_workspace_idx on public.automations (workspace_id, status);

create table public.automation_nodes (
  id            uuid primary key default gen_random_uuid(),
  workspace_id  uuid not null,
  automation_id uuid not null,
  node_key      text not null,
  type          public.node_type not null,
  config        jsonb not null default '{}'::jsonb,
  position_x    double precision not null default 0,
  position_y    double precision not null default 0,
  unique (automation_id, node_key),
  foreign key (automation_id, workspace_id) references public.automations (id, workspace_id) on delete cascade
);

create table public.automation_edges (
  id              uuid primary key default gen_random_uuid(),
  workspace_id    uuid not null,
  automation_id   uuid not null,
  source_node_key text not null,
  target_node_key text not null,
  source_handle   text,
  label           text,
  check (source_node_key <> target_node_key),
  foreign key (automation_id, workspace_id) references public.automations (id, workspace_id) on delete cascade,
  foreign key (automation_id, source_node_key) references public.automation_nodes (automation_id, node_key) on delete cascade,
  foreign key (automation_id, target_node_key) references public.automation_nodes (automation_id, node_key) on delete cascade
);
create index automation_edges_automation_idx on public.automation_edges (automation_id);

-- ---------------------------------------------------------------------------
-- Eventos recebidos (webhook ou consulta periódica)
-- ---------------------------------------------------------------------------
create table public.webhook_events (
  id             uuid primary key default gen_random_uuid(),
  -- Nulo quando o evento é de uma conta ainda não conectada a nenhum workspace.
  workspace_id   uuid references public.workspaces (id) on delete cascade,
  account_ig_id  text not null,
  source         public.event_source not null,
  -- Mesma chave para o mesmo evento vindo por webhook ou por consulta: evita duplicidade.
  event_key      text not null unique,
  field          text not null,
  kind           text not null,
  sender_ig_id   text,
  is_echo        boolean not null default false,
  payload        jsonb not null,
  status         public.event_status not null default 'received',
  error          text,
  occurred_at    timestamptz not null,
  received_at    timestamptz not null default now(),
  processed_at   timestamptz
);
create index webhook_events_workspace_idx on public.webhook_events (workspace_id, received_at desc);
create index webhook_events_pending_idx on public.webhook_events (received_at) where status = 'received';

create table public.automation_executions (
  id               uuid primary key default gen_random_uuid(),
  workspace_id     uuid not null,
  automation_id    uuid not null,
  automation_version integer not null,
  contact_id       uuid,
  conversation_id  uuid,
  trigger_event_id uuid references public.webhook_events (id) on delete set null,
  status           public.execution_status not null default 'queued',
  current_node_key text,
  context          jsonb not null default '{}'::jsonb,
  error            text,
  resume_at        timestamptz,
  started_at       timestamptz not null default now(),
  finished_at      timestamptz,
  -- Um mesmo evento nunca dispara a mesma automação duas vezes.
  unique (automation_id, trigger_event_id),
  foreign key (automation_id, workspace_id) references public.automations (id, workspace_id) on delete cascade,
  foreign key (contact_id, workspace_id) references public.contacts (id, workspace_id) on delete cascade,
  foreign key (conversation_id, workspace_id) references public.conversations (id, workspace_id) on delete cascade
);
create index automation_executions_queue_idx on public.automation_executions (resume_at)
  where status in ('queued', 'waiting');
create index automation_executions_workspace_idx on public.automation_executions (workspace_id, started_at desc);

-- ---------------------------------------------------------------------------
-- IA e base de conhecimento
-- ---------------------------------------------------------------------------
create table public.knowledge_base (
  id           uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces (id) on delete cascade,
  type         public.kb_type not null default 'faq',
  title        text not null check (length(trim(title)) between 1 and 200),
  content      text not null default '',
  active       boolean not null default true,
  created_at   timestamptz not null default now(),
  updated_at   timestamptz not null default now()
);
create index knowledge_base_workspace_idx on public.knowledge_base (workspace_id, active);

create table public.ai_settings (
  workspace_id   uuid primary key references public.workspaces (id) on delete cascade,
  enabled        boolean not null default false,
  assistant_name text not null default 'Assistente',
  personality    text not null default '',
  tone           text not null default 'neutro',
  goal           text not null default '',
  instructions   text not null default '',
  autonomy       public.ai_autonomy not null default 'faq_only',
  handoff        public.ai_handoff not null default 'both',
  updated_at     timestamptz not null default now()
);

-- ---------------------------------------------------------------------------
-- Auditoria
-- ---------------------------------------------------------------------------
create table public.audit_logs (
  id           bigint generated always as identity primary key,
  workspace_id uuid references public.workspaces (id) on delete cascade,
  actor_id     uuid references public.profiles (id) on delete set null,
  action       text not null,
  entity       text not null,
  entity_id    text,
  metadata     jsonb not null default '{}'::jsonb,
  created_at   timestamptz not null default now()
);
create index audit_logs_workspace_idx on public.audit_logs (workspace_id, created_at desc);

-- ---------------------------------------------------------------------------
-- updated_at
-- ---------------------------------------------------------------------------
do $$
declare t text;
begin
  foreach t in array array[
    'workspaces', 'profiles', 'connected_accounts', 'account_credentials', 'contacts',
    'conversations', 'automations', 'knowledge_base', 'ai_settings'
  ] loop
    execute format('create trigger set_updated_at before update on public.%I
                    for each row execute function public.set_updated_at()', t);
  end loop;
end $$;
