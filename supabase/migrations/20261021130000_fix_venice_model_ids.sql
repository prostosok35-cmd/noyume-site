-- Правки каталога Venice по факту живого /models?type=all (окт 2026):
-- предыдущий сид содержал три api_id, которых у провайдера нет.

-- 1) Мини-Max H3: вариант «enhanced image→video» отсутствует в каталоге
--    (есть только enhanced text→video и enhanced reference→video).
--    Ближайшая реальная модель того же семейства — minimax-h3-image-to-video.
update ai_models
   set api_id = 'minimax-h3-image-to-video',
       display_label = 'MiniMax H3 (image→video)'
 where provider = 'venice'
   and api_id = 'minimax-h3-enhanced-image-to-video';

-- 2) ElevenLabs TTS: /audio/quote не принимает tts-модели (404 «model not
--    found»), поэтому цена по квоте для него невозможна. Тарифицируем по
--    символам, как остальные озвучки: $0.02 за 200 знаков → 15 Y с наценкой.
update ai_models
   set price_unit = 'voice-200-chars',
       price_y = 15,
       inactive_reason = null
 where provider = 'venice'
   and api_id = 'elevenlabs-tts-v4';

-- 3) Inworld/MiniMax Speech существуют в каталоге провайдера (тип tts) и
--    работают через /audio/speech — оставляем включёнными, но фиксируем
--    причину, если провайдер начнёт отдавать 404: админ увидит её в списке.
update ai_models
   set inactive_reason = null
 where provider = 'venice'
   and kind = 'tts'
   and active = true;
