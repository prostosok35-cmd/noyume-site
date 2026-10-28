-- ai_models: здоровье моделей провайдера.
-- Фон-проверка (ai-health edge function, раз в 3 часа) пишет:
--   health_status: unknown (ещё не проверяли) | ok | down
--   health_checked_at — когда проверяли, health_error — почему down.
-- Колонки публично читаются (RLS SELECT уже открыт), секретов нет.

alter table ai_models
  add column if not exists health_status text not null default 'unknown',
  add column if not exists health_checked_at timestamptz,
  add column if not exists health_error text;

-- Валидация значения: простая CHECK-целостность статуса здоровья.
alter table ai_models drop constraint if exists ai_models_health_status_check;
alter table ai_models
  add constraint ai_models_health_status_check
  check (health_status in ('unknown', 'ok', 'down'));

-- Индекс для выборки «что проверять» по kind
create index if not exists idx_ai_models_health_check
  on ai_models (kind, active)
  where active = true;
