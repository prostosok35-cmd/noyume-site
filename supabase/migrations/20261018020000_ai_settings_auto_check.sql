-- Тумблер автопроверки моделей (правится в админке, AI Models).
-- Отдельная миграция, потому что ai_settings уже создана раньше
-- (20261016000000) и могла быть применена у пользователя.

alter table ai_settings
  add column if not exists auto_check boolean not null default true;
