-- Каталог моделей Venice (проверено по docs.venice.ai, окт 2026).
-- Провайдер: 'venice' (resolv в ai-proxy). Ключ — секрет VENICE_API_KEY
-- (или дефолтный AI_API_KEY). Модели включаются сразу по решению владельца:
-- пока ключ не задан, ai-proxy честно вернёт 503, health-крон покажет down.

-- 1) Расширяем словари kind / price_unit (музыка и звуки — new kinds,
--    quote-тарификация — new unit).
alter table ai_models drop constraint if exists ai_models_kind_check;
alter table ai_models
  add constraint ai_models_kind_check
  check (kind in ('chat','image','image-edit','video','tts','music','sfx'));

alter table ai_models drop constraint if exists ai_models_price_unit_check;
alter table ai_models
  add constraint ai_models_price_unit_check
  check (price_unit in ('message','image','edit','voice-200-chars','video-quote','audio-quote','music-gen'));

-- 2) Модели Venice.
-- Курс: 1 Y = $0.002 (500 Y = $1). Chat-модели uncensored → rating adult
-- (раскрываются в чате после включения 18+-режима, как в 5.6 спеки).
insert into ai_models (kind, provider, api_id, display_label, rating, tier, price_y, price_unit, active, inactive_reason, tags, sort_order) values
  ('chat','venice','venice-uncensored-1-2','Venice Uncensored 1.2','adult',null,1,'message',true,null,array['эконом','rp','18+'],10),
  ('chat','venice','e2ee-gemma-4-26b-a4b-uncensored-p','Gemma 4 26B E2EE Uncensored','adult',null,1,'message',true,null,array['эконом','rp','18+','приватный e2ee'],20),
  ('chat','venice','aion-labs-aion-3-5-mini','Aion 3.5 Mini','adult',null,2,'message',true,null,array['rp','качество','18+'],30),
  ('image','venice','seedream-v4','Seedream V4.5','sfw',null,35,'image',true,null,array['аниме','реализм','4k'],10),
  ('image-edit','venice','qwen-edit-uncensored','Qwen Edit Uncensored','adult',null,30,'edit',true,null,array['правка','18+'],10)
on conflict (provider, api_id) do nothing;

-- Видео: цена ТОЛЬКО через /video/quote (зависит от длительности/разрешения) —
-- price_unit 'video-quote', price_y 0 (в UI показывается quote).
insert into ai_models (kind, provider, api_id, display_label, rating, tier, price_y, price_unit, active, inactive_reason, tags, sort_order) values
  ('video','venice','minimax-h3-enhanced-text-to-video','MiniMax H3 Enhanced (text→video)','sfw',null,0,'video-quote',true,null,array['видео'],10),
  ('video','venice','minimax-h3-enhanced-image-to-video','MiniMax H3 Enhanced (image→video)','sfw',null,0,'video-quote',true,null,array['видео','по-референсу'],20),
  ('video','venice','minimax-h3-enhanced-reference-to-video','MiniMax H3 Enhanced (референс→video)','sfw',null,0,'video-quote',true,null,array['видео','референс-клип'],30),
  ('video','venice','wan-2-7-enhanced-text-to-video','Wan 2.7 Enhanced (text→video)','sfw',null,0,'video-quote',true,null,array['видео'],40),
  ('video','venice','wan-2-7-enhanced-image-to-video','Wan 2.7 Enhanced (image→video)','sfw',null,0,'video-quote',true,null,array['видео','по-картинке'],50)
on conflict (provider, api_id) do nothing;

-- TTS: синхронный POST /audio/speech (OpenAI-совместим). Цены за ~200 симв.
insert into ai_models (kind, provider, api_id, display_label, rating, tier, price_y, price_unit, active, inactive_reason, tags, sort_order) values
  ('tts','venice','tts-inworld-1-5-max','Inworld TTS 1.5 Max','sfw',null,3,'voice-200-chars',true,null,array['голос','дешёвый'],10),
  ('tts','venice','tts-minimax-speech-02-hd','MiniMax Speech-02 HD','sfw',null,25,'voice-200-chars',true,null,array['голос','hd'],20)
on conflict (provider, api_id) do nothing;

-- Музыка и звуки: цена через /audio/quote (sonilo/seed-audio — за секунду)
-- или за генерацию (lyria 3 Pro $0.10 → 75 Y с наценкой).
insert into ai_models (kind, provider, api_id, display_label, rating, tier, price_y, price_unit, active, inactive_reason, tags, sort_order) values
  ('sfx','venice','sonilo-v1-1-sound-effects','Sonilo V1.1 — звуковые эффекты','sfw',null,0,'audio-quote',true,null,array['sfx','quote'],10),
  ('sfx','venice','seed-audio-1-0','Seed Audio 1.0 — звуки/аудио','sfw',null,0,'audio-quote',true,null,array['аудио','quote'],20),
  ('tts','venice','elevenlabs-tts-v4','ElevenLabs TTS v4','sfw',null,0,'audio-quote',true,null,array['голос','quote'],30),
  ('music','venice','lyria-3-pro','Lyria 3 Pro — музыка','sfw',null,75,'music-gen',true,null,array['музыка'],10)
on conflict (provider, api_id) do nothing;
