-- Публичное чтение после второго аудита.
--
-- 1) ai_models отдавался анониму целиком: вместе с inactive_reason и
--    health_error (внутренние ошибки провайдеров) и выключенными моделями.
--    Оставляем только активные строки и только колонки, нужные витрине.
--    Запись по-прежнему только service_role (admin-api).
-- 2) chat_characters: RLS-политика была, но у anon/authenticated не было
--    гранта SELECT — ростер гостей падал с 401. Выдаём чтение только
--    безопасных колонок: system_prompt остаётся серверным (его читает
--    ai-proxy под service_role).

begin;

-- Каталог моделей: активные строки, без служебных ошибок.
drop policy if exists "public_select_ai_models" on public.ai_models;
create policy "public_select_ai_models"
  on public.ai_models for select
  using (active = true);

revoke select on table public.ai_models from anon, authenticated;
grant select (
  id, kind, provider, api_id, display_label, rating, tier, price_y,
  price_unit, active, tags, sort_order, health_status, health_checked_at
) on table public.ai_models to anon, authenticated;

-- Ростер персонажей: гостям нужны карточки, но не системный промпт.
-- RLS-политика public_select_active_chat_characters оставляет только is_active.
revoke all on table public.chat_characters from anon, authenticated;
grant select (
  id, world_id, name, tagline, avatar_url, category, description,
  personality, scenario, first_message, alt_greetings, example_dialogue,
  spontaneity, mood, unexpected_chance, sort_order, is_active,
  created_at, updated_at
) on table public.chat_characters to anon, authenticated;

notify pgrst, 'reload schema';

commit;
