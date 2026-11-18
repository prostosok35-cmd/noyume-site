-- Каталог Vibecode: все актуальные текстовые модели и картинки (55 шт.).
-- Сгенерировано из живого https://vibecode.moe/v1/models 17.11.2026.
--
-- Цены в Y: 1–5 по семействам, чтобы дешёвые модели оставались доступными,
-- а флагманы открывались на Yume/Pro. Uncensored/abliterated помечены тегом
-- 'uncensored' и остаются 18+; фильтр в чате читает именно этот тег.
-- Ofox-чат уходит в архив: его модели заменены, но изображения/видео/TTS
-- Ofox пока оставлены как отдельный провайдер.

insert into public.ai_models
  (kind, provider, api_id, display_label, rating, tier, price_y, price_unit, active, tags, sort_order)
values
  ('chat', 'vibecode', 'codex-auto-review', 'Codex Auto Review', 'sfw', 'yume', 2, 'message', true, array['gpt', 'код'], 10),
  ('chat', 'vibecode', 'gpt-5.6-luna', 'GPT 5.6 Luna', 'sfw', null, 1, 'message', true, array['gpt', 'эконом'], 11),
  ('chat', 'vibecode', 'gpt-5.6-sol', 'GPT 5.6 Sol', 'sfw', 'yume', 2, 'message', true, array['gpt', 'умный'], 12),
  ('chat', 'vibecode', 'gpt-5.6-terra', 'GPT 5.6 Terra', 'sfw', null, 1, 'message', true, array['gpt', 'универсал'], 13),
  ('chat', 'vibecode', 'gpt-6-astra', 'GPT 6 Astra', 'sfw', 'yumePro', 3, 'message', true, array['gpt', 'флагман'], 14),
  ('chat', 'vibecode', 'gpt-6-luna', 'GPT 6 Luna', 'sfw', null, 1, 'message', true, array['gpt', 'эконом'], 15),
  ('chat', 'vibecode', 'gpt-6-sol', 'GPT 6 Sol', 'sfw', 'yume', 2, 'message', true, array['gpt', 'умный'], 16),
  ('chat', 'vibecode', 'gpt-6.1-sol', 'GPT 6.1 Sol', 'sfw', 'yume', 2, 'message', true, array['gpt', 'умный'], 17),
  ('chat', 'vibecode', 'gpt-6.1-terra', 'GPT 6.1 Terra', 'sfw', null, 1, 'message', true, array['gpt', 'универсал'], 18),
  ('chat', 'vibecode', 'claude-fable-5', 'Claude Fable 5', 'sfw', 'yumePro', 5, 'message', true, array['claude', 'флагман'], 1019),
  ('chat', 'vibecode', 'claude-fable-5-1', 'Claude Fable 5.1', 'sfw', 'yumePro', 5, 'message', true, array['claude', 'флагман'], 1020),
  ('chat', 'vibecode', 'claude-fable-5-2', 'Claude Fable 5.2', 'sfw', 'yumePro', 5, 'message', true, array['claude', 'флагман'], 1021),
  ('chat', 'vibecode', 'claude-haiku-4-5', 'Claude Haiku 4.5', 'sfw', null, 1, 'message', true, array['claude', 'быстрый'], 1022),
  ('chat', 'vibecode', 'claude-haiku-5-5', 'Claude Haiku 5.5', 'sfw', null, 1, 'message', true, array['claude', 'быстрый'], 1023),
  ('chat', 'vibecode', 'claude-opus-4-6', 'Claude Opus 4.6', 'sfw', 'yumePro', 3, 'message', true, array['claude', 'флагман'], 1024),
  ('chat', 'vibecode', 'claude-opus-4-7', 'Claude Opus 4.7', 'sfw', 'yumePro', 3, 'message', true, array['claude', 'флагман'], 1025),
  ('chat', 'vibecode', 'claude-opus-4-8', 'Claude Opus 4.8', 'sfw', 'yumePro', 3, 'message', true, array['claude', 'флагман'], 1026),
  ('chat', 'vibecode', 'claude-opus-5', 'Claude Opus 5', 'sfw', 'yumePro', 3, 'message', true, array['claude', 'флагман'], 1027),
  ('chat', 'vibecode', 'claude-opus-5-5', 'Claude Opus 5.5', 'sfw', 'yumePro', 3, 'message', true, array['claude', 'флагман'], 1028),
  ('chat', 'vibecode', 'claude-sonnet-4-6', 'Claude Sonnet 4.6', 'sfw', 'yume', 2, 'message', true, array['claude', 'ролеплей'], 1029),
  ('chat', 'vibecode', 'claude-sonnet-5', 'Claude Sonnet 5', 'sfw', 'yume', 2, 'message', true, array['claude', 'ролеплей'], 1030),
  ('chat', 'vibecode', 'claude-sonnet-5-5', 'Claude Sonnet 5.5', 'sfw', 'yume', 2, 'message', true, array['claude', 'ролеплей'], 1031),
  ('chat', 'vibecode', 'gemini-3-flash-preview', 'Gemini 3 Flash', 'sfw', null, 1, 'message', true, array['gemini', 'быстрый'], 2032),
  ('chat', 'vibecode', 'gemini-3.1-pro-preview', 'Gemini 3.1 Pro', 'sfw', 'yumePro', 3, 'message', true, array['gemini', 'флагман'], 2033),
  ('chat', 'vibecode', 'gemini-3.8-flash', 'Gemini 3.8 Flash', 'sfw', null, 1, 'message', true, array['gemini', 'быстрый'], 2034),
  ('chat', 'vibecode', 'gemini-4-argon', 'Gemini 4 Argon', 'sfw', 'yume', 2, 'message', true, array['gemini', 'умный'], 2035),
  ('chat', 'vibecode', 'gemini-4-carbon', 'Gemini 4 Carbon', 'sfw', 'yume', 2, 'message', true, array['gemini', 'умный'], 2036),
  ('chat', 'vibecode', 'gemini-4-hydrogen', 'Gemini 4 Hydrogen', 'sfw', 'yume', 2, 'message', true, array['gemini', 'умный'], 2037),
  ('chat', 'vibecode', 'grok-4-5', 'Grok 4.5', 'sfw', null, 1, 'message', true, array['grok', 'быстрый'], 3038),
  ('chat', 'vibecode', 'grok-4-6', 'Grok 4.6', 'sfw', null, 1, 'message', true, array['grok', 'быстрый'], 3039),
  ('chat', 'vibecode', 'grok-4-7', 'Grok 4.7', 'sfw', 'yume', 2, 'message', true, array['grok', 'флагман'], 3040),
  ('chat', 'vibecode', 'kimi-k3.1-pro', 'Kimi K3.1 Pro', 'sfw', 'yume', 2, 'message', true, array['kimi', 'длинный контекст'], 4041),
  ('chat', 'vibecode', 'kimi-k3.1-pro-uncensored', 'Kimi K3.1 Pro Uncensored', 'adult', 'yumePro', 3, 'message', true, array['kimi', 'длинный контекст', 'uncensored'], 4042),
  ('chat', 'vibecode', 'deepseek-flash', 'DeepSeek Flash', 'sfw', null, 1, 'message', true, array['deepseek', 'эконом'], 5043),
  ('chat', 'vibecode', 'deepseek-v4-flash', 'DeepSeek V4 Flash', 'sfw', null, 1, 'message', true, array['deepseek', 'эконом'], 5044),
  ('chat', 'vibecode', 'deepseek-v4-pro', 'DeepSeek V4 Pro', 'sfw', 'yume', 2, 'message', true, array['deepseek', 'рассуждения'], 5045),
  ('chat', 'vibecode', 'deepseek-v4.1-flash', 'DeepSeek V4.1 Flash', 'sfw', null, 1, 'message', true, array['deepseek', 'эконом'], 5046),
  ('chat', 'vibecode', 'deepseek-v4.1-flash-abliterated', 'DeepSeek V4.1 Flash Abliterated', 'adult', 'yume', 2, 'message', true, array['deepseek', 'рассуждения', 'uncensored'], 5047),
  ('chat', 'vibecode', 'glm-5.3-flash', 'GLM 5.3 Flash', 'sfw', null, 1, 'message', true, array['glm', 'эконом'], 6048),
  ('chat', 'vibecode', 'glm-5.3-flash-abliterated', 'GLM 5.3 Flash Abliterated', 'adult', null, 1, 'message', true, array['glm', 'эконом', 'uncensored'], 6049),
  ('chat', 'vibecode', 'glm-5.3-flashx', 'GLM 5.3 FlashX', 'sfw', null, 1, 'message', true, array['glm', 'эконом'], 6050),
  ('chat', 'vibecode', 'jev-1.13.0', 'Jev 1.13.0', 'sfw', null, 1, 'message', true, array['jev', 'ролеплей'], 7051),
  ('chat', 'vibecode', 'jev-1.14.0', 'Jev 1.14.0', 'sfw', null, 1, 'message', true, array['jev', 'ролеплей'], 7052),
  ('chat', 'vibecode', 'jev-latest', 'Jev', 'sfw', null, 1, 'message', true, array['jev', 'ролеплей'], 7053),
  ('image', 'vibecode', 'gpt-image-2', 'GPT Image 2', 'sfw', null, 3, 'image', true, array['gpt', 'универсал'], 10),
  ('image', 'vibecode', 'gpt-image-2.5', 'GPT Image 2.5', 'sfw', 'yume', 4, 'image', true, array['gpt', 'детали'], 20),
  ('image', 'vibecode', 'gpt-image-2.5-flare', 'GPT Image 2.5 Flare', 'sfw', 'yume', 4, 'image', true, array['gpt', 'арт'], 30),
  ('image', 'vibecode', 'gpt-image-2.5-sunburst', 'GPT Image 2.5 Sunburst', 'sfw', 'yume', 4, 'image', true, array['gpt', 'свет'], 40),
  ('image', 'vibecode', 'gpt-image-2.6-flare', 'GPT Image 2.6 Flare', 'sfw', 'yumePro', 5, 'image', true, array['gpt', 'премиум'], 50),
  ('image', 'vibecode', 'gpt-image-2.6-sunburst', 'GPT Image 2.6 Sunburst', 'sfw', 'yumePro', 5, 'image', true, array['gpt', 'премиум'], 60),
  ('image', 'vibecode', 'gpt-image-2-vip', 'GPT Image 2 VIP', 'sfw', 'yumePro', 5, 'image', true, array['gpt', '4K'], 70),
  ('image', 'vibecode', 'nano-banana-2', 'Nano Banana 2', 'sfw', null, 3, 'image', true, array['nano-banana', 'аниме'], 80),
  ('image', 'vibecode', 'nano-banana-pro', 'Nano Banana Pro', 'sfw', 'yume', 4, 'image', true, array['nano-banana', '4K'], 90),
  ('image', 'vibecode', 'nano-banana-2-lite', 'Nano Banana 2 Lite', 'sfw', null, 2, 'image', true, array['nano-banana', 'эконом'], 100),
  ('image', 'vibecode', 'nano-banana-2.1', 'Nano Banana 2.1', 'sfw', null, 3, 'image', true, array['nano-banana', 'аниме'], 110)
on conflict (provider, api_id) do update set
  display_label = excluded.display_label,
  rating = excluded.rating,
  tier = excluded.tier,
  price_y = excluded.price_y,
  price_unit = excluded.price_unit,
  active = true,
  inactive_reason = null,
  tags = excluded.tags,
  sort_order = excluded.sort_order,
  updated_at = now();

-- Vibecode заменяет Ofox именно в чате. Видео/TTS/картинки Ofox не трогаем:
-- для них у Vibecode нет проверенного контракта, а Problembo остаётся вторым.
update public.ai_models
   set active = false,
       inactive_reason = 'заменено каталогом Vibecode',
       updated_at = now()
 where provider = 'ofox'
   and kind = 'chat';

-- Контроль: select provider, kind, count(*) from ai_models where active group by 1,2 order by 1,2;
