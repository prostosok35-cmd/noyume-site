-- ai_models — каталог студийных моделей, управляемый из админки.
-- Цель: хозяин сайта добавляет/включает модели (текст, картинки, видео,
-- аудио) прямо в админке, без правки кода и пересборки сайта.
-- Секреты провайдеров здесь НЕ хранятся — только в Secrets edge-functions.

create table if not exists ai_models (
  id uuid primary key default gen_random_uuid(),
  kind text not null check (kind in ('chat','image','image-edit','video','tts')),
  provider text not null default 'vibecode',
  api_id text not null,
  display_label text not null default '',
  rating text not null default 'sfw' check (rating in ('sfw','adult')),
  tier text check (tier in ('free','yume','yumePro')),
  price_y integer not null default 1 check (price_y >= 0),
  price_unit text not null default 'image'
    check (price_unit in ('message','image','edit','voice-200-chars','video-quote')),
  active boolean not null default false,
  inactive_reason text,
  tags text[] not null default '{}',
  sort_order integer not null default 100,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (provider, api_id)
);

create index if not exists idx_ai_models_kind_sort
  on ai_models (kind, sort_order);

alter table ai_models enable row level security;

-- Чтение публично (в таблице нет секретов; UI берёт активные + inactive_reason).
drop policy if exists "public_select_ai_models" on ai_models;
create policy "public_select_ai_models"
  on ai_models for select
  using (true);

-- Запись: только service_role (edge-function admin-api под админ-паролем).

-- updated_at автотач (функция из 20260825122923_create_catalog_tables.sql)
drop trigger if exists trg_ai_models_updated_at on ai_models;
create trigger trg_ai_models_updated_at
  before update on ai_models
  for each row execute function update_updated_at_column();

-- Стартовый каталог: провайдер vibecode.moe (OpenAI-совместимый, base URL
-- задаётся секретом AI_BASE_URL распадённого edge-function ai-proxy).
-- Активны только подтвержденные модели: chat grok-4-7 и image-модели
-- из документации сервиса. Видео/TTS добавляются из админки, когда
-- провайдер подтвердит соответствующие endpoints.
insert into ai_models (kind, provider, api_id, display_label, rating, tier, price_y, price_unit, active, tags, sort_order) values
  ('chat', 'vibecode', 'grok-4-7', 'Grok 4.7', 'sfw', null, 3, 'message', true, array['универсальный','быстрый'], 10),
  ('image', 'vibecode', 'nano-banana-2.1', 'Nano Banana 2.1', 'sfw', null, 25, 'image', true, array['аниме','текст-на-картинке'], 10),
  ('image', 'vibecode', 'gpt-image-2', 'GPT Image 2', 'sfw', null, 20, 'image', true, array['реализм','универсал'], 20)
on conflict (provider, api_id) do nothing;
