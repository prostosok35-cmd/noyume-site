-- Закрываем прямой доступ к пользовательским данным через публичный anon-ключ.
--
-- До этой миграции политики user_chats и user_files были `using (true)`:
-- фильтр `device_key` жил только в клиенте, поэтому любой мог прочитать,
-- изменить или удалить все строки через REST API Supabase. Теперь:
--
--   1) user_chats: RLS сверяет device_key с заголовком x-device-key,
--      который Supabase-клиент сайта добавляет к каждому запросу.
--      Без заголовка не видно ни одной строки.
--   2) user_files: клиент таблицу напрямую не читает — только admin-api
--      с service_role. Публичные гранты и политика убираются совсем.
--   3) ai_settings: системная персона и белый список нужны только
--      ai-proxy/админке (service_role). Публичное чтение закрыто.
--   4) chat_characters: публично выдаются только безопасные колонки,
--      system_prompt остаётся серверным.
--
-- device_key — по-прежнему «предъявительский» секрет устройства. Он не
-- заменяет вход, но перестаёт быть бесполезным: перебор чужих строк и
-- массовое удаление через anon-ключ закрыты. При появлении auth.uid()
-- политика user_chats меняется на `auth.uid() = user_id`.

-- ── 1. user_chats: изоляция по заголовку устройства ─────────────────────
drop policy if exists "device_isolation" on public.user_chats;
create policy "device_isolation"
  on public.user_chats
  for all
  to anon, authenticated
  using (
    device_key = coalesce(
      current_setting('request.headers', true)::jsonb ->> 'x-device-key',
      ''
    )
  )
  with check (
    device_key = coalesce(
      current_setting('request.headers', true)::jsonb ->> 'x-device-key',
      ''
    )
  );

-- RLS не защищает TRUNCATE: убираем лишние права у публичных ролей.
revoke truncate, references, trigger on public.user_chats from anon, authenticated;

-- ── 2. user_files: только service_role ──────────────────────────────────
drop policy if exists "device_isolation_files" on public.user_files;
revoke all on public.user_files from anon, authenticated;

-- ── 3. ai_settings: системная персона не публична ──────────────────────
drop policy if exists "public_select_ai_settings" on public.ai_settings;
revoke all on public.ai_settings from anon, authenticated;

-- ── 4. chat_characters: публично только карточка, без system_prompt ─────
revoke all on public.chat_characters from anon, authenticated;
grant select (
  id,
  world_id,
  name,
  tagline,
  avatar_url,
  category,
  description,
  personality,
  scenario,
  first_message,
  alt_greetings,
  example_dialogue,
  spontaneity,
  mood,
  unexpected_chance,
  sort_order,
  is_active,
  created_at,
  updated_at
) on public.chat_characters to anon, authenticated;

-- PostgREST кэширует схему и права: просим перечитать их сразу.
notify pgrst, 'reload schema';
