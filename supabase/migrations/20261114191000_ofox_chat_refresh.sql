-- Обновление чат-каталога Ofox по живому /v1/models (14.11.2026).
--
-- Что изменилось на стороне провайдера:
--   • Claude Haiku 5.5 больше нет в каталоге — заменяем на Claude Sonnet 5.5;
--   • GPT-6 Luna уступила место GPT-6.1 Terra/Sol;
--   • Grok 4.6 обновлён до 4.7, а дешёвый Grok 4.1 Fast (2M контекста)
--     становится базовой моделью;
--   • появились Gemini 3.8 Flash и Qwen3.8 Max.
--
-- Цены в Y посчитаны по худшему сценарию нового контекста (10K входа +
-- 1.2K выхода) с минимальной маржой 15% после налога, эквайринга и FX.
-- Поэтому дорогие модели стоят 2 Y, а не «3 единицы квоты»: ограничивать
-- доступ больше не нужно, цена сама покрывает себестоимость.
--
-- Старые строки не удаляем: на них ссылаются история и localStorage. Они
-- просто выключаются, а клиент при выборе несуществующей модели падает на
-- первую живую.

-- 1) Устаревшие/исчезнувшие чат-модели — в архив.
update public.ai_models
   set active = false,
       inactive_reason = 'заменена более новой моделью Ofox (14.11.2026)',
       updated_at = now()
 where provider = 'ofox'
   and kind = 'chat'
   and api_id in (
     'openai/gpt-6-luna',
     'anthropic/claude-haiku-5.5',
     'x-ai/grok-4.6'
   );

-- 2) Актуальный чат-каталог. Цены — от фактических ставок за 1M токенов.
insert into public.ai_models
  (kind, provider, api_id, display_label, rating, tier, price_y, price_unit, quota_units, active, tags, sort_order)
values
  ('chat', 'ofox', 'openai/gpt-6.1-terra', 'GPT-6.1 Terra', 'sfw', null, 1, 'message', 1, true, array['быстрый','эконом','универсал'], 10),
  ('chat', 'ofox', 'openai/gpt-6.1-sol', 'GPT-6.1 Sol', 'sfw', null, 2, 'message', 1, true, array['умный','премиум'], 20),
  ('chat', 'ofox', 'anthropic/claude-sonnet-5.5', 'Claude Sonnet 5.5', 'sfw', null, 2, 'message', 1, true, array['ролеплей','длинный контекст','эмоции'], 30),
  ('chat', 'ofox', 'google/gemini-3.8-flash', 'Gemini 3.8 Flash', 'sfw', null, 2, 'message', 1, true, array['длинный контекст','универсал'], 40),
  ('chat', 'ofox', 'qwen/qwen3.8-flash', 'Qwen3.8 Flash', 'sfw', null, 1, 'message', 1, true, array['эконом','быстрый'], 50),
  ('chat', 'ofox', 'qwen/qwen3.8-max', 'Qwen3.8 Max', 'sfw', null, 2, 'message', 1, true, array['умный','премиум'], 60),
  ('chat', 'ofox', 'z-ai/glm-5.3-flash', 'GLM-5.3 Flash', 'sfw', null, 1, 'message', 1, true, array['эконом','ролеплей'], 70),
  ('chat', 'ofox', 'volcengine/doubao-seed-character', 'Doubao Seed Character', 'sfw', null, 1, 'message', 1, true, array['персонажи','ролеплей'], 80),
  ('chat', 'ofox', 'deepseek/deepseek-v4.1-flash', 'DeepSeek V4.1 Flash', 'sfw', null, 1, 'message', 1, true, array['рассуждения','умный'], 90),
  ('chat', 'ofox', 'minimax/minimax-m3', 'MiniMax M3', 'sfw', null, 2, 'message', 1, true, array['длинный контекст','премиум'], 100),
  ('chat', 'ofox', 'x-ai/grok-4.1-fast', 'Grok 4.1 Fast', 'sfw', null, 1, 'message', 1, true, array['базовая','2M контекста','быстрая'], 110),
  ('chat', 'ofox', 'x-ai/grok-4.7', 'Grok 4.7', 'sfw', null, 2, 'message', 1, true, array['флагман','логика','персонажи'], 120)
on conflict (provider, api_id) do update set
  display_label = excluded.display_label,
  rating = excluded.rating,
  tier = excluded.tier,
  price_y = excluded.price_y,
  price_unit = excluded.price_unit,
  quota_units = excluded.quota_units,
  active = true,
  inactive_reason = null,
  tags = excluded.tags,
  sort_order = excluded.sort_order,
  updated_at = now();

-- 3) Все активные чат-модели тратят одну единицу бесплатной квоты. Раньше
--    Grok/MiniMax списывали 3, DeepSeek 2 — это и было «ограничение вместо
--    цены». Теперь ограничение снято, а дорогая модель просто стоит 2 Y.
update public.ai_models
   set quota_units = 1,
       updated_at = now()
 where kind = 'chat'
   and active
   and quota_units is distinct from 1;

-- 4) Белый список для старых клиентов: те же id, чтобы запрос не уходил
--    в дефолтного провайдера. Цена в конце строки — подпись, не биллинг.
update public.ai_settings
   set allowed_models = array[
     'openai/gpt-6.1-terra|GPT-6.1 Terra||1',
     'openai/gpt-6.1-sol|GPT-6.1 Sol||2',
     'anthropic/claude-sonnet-5.5|Claude Sonnet 5.5||2',
     'google/gemini-3.8-flash|Gemini 3.8 Flash||2',
     'qwen/qwen3.8-flash|Qwen3.8 Flash||1',
     'qwen/qwen3.8-max|Qwen3.8 Max||2',
     'z-ai/glm-5.3-flash|GLM-5.3 Flash||1',
     'volcengine/doubao-seed-character|Doubao Seed Character||1',
     'deepseek/deepseek-v4.1-flash|DeepSeek V4.1 Flash||1',
     'minimax/minimax-m3|MiniMax M3||2',
     'x-ai/grok-4.1-fast|Grok 4.1 Fast||1',
     'x-ai/grok-4.7|Grok 4.7||2'
   ]
 where id = true;

-- Контроль после применения:
-- select api_id, display_label, price_y, quota_units, active
-- from public.ai_models where kind='chat' and provider='ofox' order by sort_order;
