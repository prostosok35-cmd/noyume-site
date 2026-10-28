-- Настройки AI-прокси (single-row): системный промпт-персона и белый список
-- моделей, которые админ разрешает пользователям чата.
-- Ключ провайдера НИКОГДА не живёт в этой таблице — только в Secrets
-- edge-function (AI_API_KEY), чтобы ни клиент, ни дамп БД его не утекли.

create table if not exists ai_settings (
  id boolean primary key default true check (id),
  system_prompt text not null default '',
  allowed_models text[] not null default '{}',
  -- Автопроверка здоровья моделей (ai-health) раз в 3 часа; правится в админке.
  auto_check boolean not null default true,
  updated_at timestamptz not null default now()
);

-- Единственная строка настроек
insert into ai_settings (id) values (true) on conflict (id) do nothing;

alter table ai_settings enable row level security;

-- Чтение публично (там нет секретов); используется edge-function и UI-белый
-- список моделей. Реализован аналог public_select_* политики каталога.
drop policy if exists "public_select_ai_settings" on ai_settings;
create policy "public_select_ai_settings"
  on ai_settings for select
  using (true);

-- Запись — только service_role (edge-function под админ-паролем),
-- никаких политик INSERT/UPDATE/DELETE для anon/authenticated.

-- updated_at автотач при обновлении строки (функция создана в
-- 20260825122923_create_catalog_tables.sql)
drop trigger if exists trg_ai_settings_updated_at on ai_settings;
create trigger trg_ai_settings_updated_at
  before update on ai_settings
  for each row execute function update_updated_at_column();
