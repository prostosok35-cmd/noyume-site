-- Каталог на двух провайдерах: Ofox (текст, картинки, видео, TTS) и
-- Problembo (картинки 18+, видео, музыка). Старые vibecode/venice/openrouter
-- больше не продаются: их модели выключаются, а не удаляются — история
-- генераций и ссылки в user_files продолжают работать.
--
-- Цены в Y = безубыточная цена от себестоимости (src/constants/modelCosts.ts,
-- формула priceForCost). Для видео price_unit = 'video-quote': сервер считает
-- цену по секундам (VIDEO_USD_PER_SECOND в ai-proxy), показывая её до списания.

-- 1) Старые провайдеры — в архив. Активные модели Ofox/Problembo не трогаем.
update ai_models
   set active = false,
       inactive_reason = 'провайдер отключён: каталог переехал на Ofox и Problembo',
       updated_at = now()
 where provider not in ('ofox', 'problembo');

-- 2) Белый список чата (его читают старые клиенты; новый UI берёт ai_models).
--    Четвёртое поле — цена в Y за сообщение сверх квоты; для дорогих моделей
--    она же = сколько единиц пакета списывает одна реплика.
update ai_settings
   set allowed_models = array[
     'openai/gpt-6-luna|GPT-6 Luna||1',
     'anthropic/claude-haiku-5.5|Claude Haiku 5.5||1',
     'qwen/qwen3.8-flash|Qwen3.8 Flash||1',
     'z-ai/glm-5.3-flash|GLM-5.3 Flash||1',
     'volcengine/doubao-seed-character|Doubao Seed Character||1',
     'deepseek/deepseek-v4.1-flash|DeepSeek V4.1 Flash||2',
     'minimax/minimax-m3|MiniMax M3||3'
   ]
 where id = true;

-- 3) Ofox: текст (цены посчитаны от $0.10/$0.50 … $0.60/$2.40 за 1M токенов).
insert into ai_models
  (kind, provider, api_id, display_label, rating, tier, price_y, price_unit, active, tags, sort_order)
values
  ('chat', 'ofox', 'openai/gpt-6-luna', 'GPT-6 Luna', 'sfw', null, 1, 'message', true, array['быстрый','эконом','универсал'], 10),
  ('chat', 'ofox', 'anthropic/claude-haiku-5.5', 'Claude Haiku 5.5', 'sfw', null, 1, 'message', true, array['ролеплей','длинный контекст'], 20),
  ('chat', 'ofox', 'qwen/qwen3.8-flash', 'Qwen3.8 Flash', 'sfw', null, 1, 'message', true, array['эконом','быстрый'], 30),
  ('chat', 'ofox', 'z-ai/glm-5.3-flash', 'GLM-5.3 Flash', 'sfw', null, 1, 'message', true, array['эконом','ролеплей'], 40),
  ('chat', 'ofox', 'volcengine/doubao-seed-character', 'Doubao Seed Character', 'sfw', null, 1, 'message', true, array['персонажи','ролеплей'], 50),
  ('chat', 'ofox', 'deepseek/deepseek-v4.1-flash', 'DeepSeek V4.1 Flash', 'sfw', null, 2, 'message', true, array['рассуждения','умный'], 60),
  ('chat', 'ofox', 'minimax/minimax-m3', 'MiniMax M3', 'sfw', null, 3, 'message', true, array['длинный контекст','премиум'], 70),

  ('image', 'ofox', 'openai/gpt-image-2', 'GPT Image 2', 'sfw', null, 3, 'image', true, array['реализм','универсал'], 10),
  ('image', 'ofox', 'openai/gpt-image-2.5-flare', 'GPT Image 2.5 Flare', 'sfw', null, 3, 'image', true, array['арт','детали'], 20),
  ('image', 'ofox', 'google/gemini-nano-banana-2.1', 'Nano Banana 2.1', 'sfw', null, 2, 'image', true, array['аниме','текст-на-картинке'], 30),
  ('image', 'ofox', 'qwen/qwen-image-3.0', 'Qwen Image 3.0', 'sfw', null, 2, 'image', true, array['аниме','эконом'], 40),
  ('image', 'ofox', 'qwen/qwen-image-3.0-pro', 'Qwen Image 3.0 Pro', 'sfw', null, 4, 'image', true, array['аниме','премиум'], 50),

  ('video', 'ofox', 'alibaba/wan-3.0', 'Wan 3.0', 'sfw', null, 0, 'video-quote', true, array['text-to-video','5–10 с'], 10),
  ('video', 'ofox', 'alibaba/wan-3.0-prime', 'Wan 3.0 Prime', 'sfw', null, 0, 'video-quote', true, array['text-to-video','премиум'], 20),
  ('video', 'ofox', 'bytedance/seedance-2.0-fast', 'Seedance 2.0 Fast', 'sfw', null, 0, 'video-quote', true, array['быстрое видео'], 30),
  ('video', 'ofox', 'bytedance/seedance-2.5', 'Seedance 2.5', 'sfw', null, 0, 'video-quote', true, array['кино','со звуком'], 40),

  ('tts', 'ofox', 'elevenlabs/eleven_v4', 'ElevenLabs v4', 'sfw', null, 1, 'voice-200-chars', true, array['озвучка','эмоции'], 10),
  ('tts', 'ofox', 'google/gemini-3.8-flash-tts', 'Gemini 3.8 Flash TTS', 'sfw', null, 1, 'voice-200-chars', true, array['озвучка','быстро'], 20)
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

-- 4) Problembo: аниме и 18+ картинки (реальные id из каталога, ноябрь 2026).
insert into ai_models
  (kind, provider, api_id, display_label, rating, tier, price_y, price_unit, active, tags, sort_order)
values
  ('image', 'problembo', 'waifu-studio-2.6', 'WaifuStudio 2.6', 'adult', null, 3, 'image', true, array['аниме','18+','вайфу'], 10),
  ('image', 'problembo', 'xl-anime-9', 'Anime XL v9', 'adult', null, 3, 'image', true, array['аниме','18+'], 20),
  ('image', 'problembo', 'animake-v1.1', 'Animake 1.1', 'adult', null, 2, 'image', true, array['аниме','18+','эконом'], 30),
  ('image', 'problembo', 'animake-v1.2', 'Animake 1.2', 'adult', null, 3, 'image', true, array['аниме','18+'], 40),
  ('image', 'problembo', 'animake-v1.3', 'Animake 1.3', 'adult', null, 3, 'image', true, array['аниме','18+','seed'], 50),
  ('image', 'problembo', 'velvet-render-v5-anime', 'Velvet Render 5.1 Anime', 'adult', null, 3, 'image', true, array['аниме','18+','мягкий свет'], 60),
  ('image', 'problembo', 'image-gpt-v3-generate', 'ImageGPT v3 Uncensored', 'adult', null, 3, 'image', true, array['18+','uncensored'], 70),
  ('image', 'problembo', 'ps-v5', 'PhotoStab v5', 'adult', null, 3, 'image', true, array['реализм','18+','нюдс'], 80),
  ('image', 'problembo', 'nano-banana-2-generate', 'Nano Banana 2 (PBO)', 'sfw', null, 3, 'image', true, array['универсал','1–4K'], 100),

  ('video', 'problembo', 'wildclips_v4.6', 'WildClips 4.6', 'adult', null, 0, 'video-quote', true, array['18+','видео'], 10),
  ('video', 'problembo', 'framy_nsfw_v1.7', 'Framy NSFW 1.7', 'adult', null, 0, 'video-quote', true, array['18+','видео'], 20),
  ('video', 'problembo', 'framy_nsfw_v1.8', 'Framy NSFW 1.8', 'adult', null, 0, 'video-quote', true, array['18+','видео','премиум'], 30),
  ('video', 'problembo', 'grok-imagine-video-1.5', 'Grok Imagine Video 1.5', 'sfw', null, 0, 'video-quote', true, array['video','быстро'], 40),

  ('music', 'problembo', 'suno-5.5', 'Suno 5.5', 'sfw', null, 8, 'music-gen', true, array['музыка','трек','со словами'], 10)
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

-- Контроль: select provider, kind, count(*) from ai_models where active group by 1,2 order by 1,2;
