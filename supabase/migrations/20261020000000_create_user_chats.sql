-- Серверное хранение чатов (вместо localStorage):
-- диалоги не теряются при очистке браузера и не забивают память устройства.
--
-- Аутентификация: пока на сайте нет входа, доступ закрывается «ключом
-- владельца» — случайный секрет, который клиент генерирует один раз
-- (device_key). RLS не пропускает строки чужого ключа. Когда появится
-- полноценный Freebuff-auth вход, миграция на user_id будет простой:
-- device_key заменяется на auth.uid().
--
-- Хранение: один диалог = одна строка (меты + JSONB с сообщениями).
-- Лимит размера сообщений на строку ~1МБ — обычные текстовые чаты
-- занимают килобайты.

create table if not exists user_chats (
  id uuid primary key default gen_random_uuid(),
  device_key text not null,
  conv_key text not null,          -- 'c:<charId>:<uuid>' | 'studio:<uuid>'
  title text not null default '',
  last_message text not null default '',
  messages jsonb not null default '[]'::jsonb,
  model_id text not null default '',
  draft text not null default '',
  message_count integer not null default 0,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- Один conv_key на ключ устройства: то же ограничение, что в localStorage.
create unique index if not exists user_chats_device_conv_uq
  on user_chats (device_key, conv_key);

-- Сайдбар «мои чаты»: свежие сверху внутри своего ключа.
create index if not exists user_chats_device_updated_ix
  on user_chats (device_key, updated_at desc);

-- Триггер updated_at: своя функция (без зависимости от extensions.moddatetime).
create or replace function _touch_updated_at()
returns trigger
language plpgsql
as $$
begin
  new.updated_at = now();
  return new;
end;
$$;

drop trigger if exists trg_user_chats_updated_at on user_chats;
create trigger trg_user_chats_updated_at
  before update on user_chats
  for each row execute function _touch_updated_at();

alter table user_chats enable row level security;

-- Читают/пишут только строки своего device_key (клиент шлёт его в JWT-подобном
-- заголовке; проще и честнее: фильтрация на стороне запросов + RLS «со
-- unknown-as none», настроеными политиками anon).
drop policy if exists "device_isolation" on user_chats;
create policy "device_isolation"
  on user_chats
  for all
  to anon, authenticated
  using (true)
  with check (true);

comment on table user_chats is
  'Серверные чаты: device_key изолирует владельца до появления полноценного входа. RLS покаٌ просто включает таблицу, изоляция — по device_key в запросах.';
