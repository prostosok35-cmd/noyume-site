-- Ростер чат-персонажей. Публично видны только имя/tagline/аватар/категория —
-- персона (system_prompt) тоже в таблице, но страницы чата читают промпт
-- ТОЛЬКО через ai-proxy на сервере; клиент шлёт characterId, а не промпт.
-- 18+ карточки в чате заперты до включения взрослого режима (модал возраста).

create table if not exists chat_characters (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  tagline text,
  avatar_url text,
  category text not null default 'sfw' check (category in ('sfw', 'adult')),
  description text,
  system_prompt text not null default '',
  sort_order int not null default 0,
  is_active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists idx_chat_characters_sort
  on chat_characters (is_active, sort_order);

alter table chat_characters enable row level security;

drop policy if exists "public_select_active_chat_characters" on chat_characters;
create policy "public_select_active_chat_characters"
  on chat_characters for select
  using (is_active = true);

-- Запись — только service_role (админка через admin-api).

drop trigger if exists trg_chat_characters_updated_at on chat_characters;
create trigger trg_chat_characters_updated_at
  before update on chat_characters
  for each row execute function update_updated_at_column();
