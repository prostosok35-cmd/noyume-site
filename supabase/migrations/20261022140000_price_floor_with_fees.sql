-- Цены каталога = себестоимость × курс × накладные × запас 15%, но отсчитанные
-- не от розницы 3 ₽, а от САМОГО ДЕШЁВОГО Y, который мы продаём: 300 Y на Pro
-- (840 ₽ −15% ≈ 2,37 ₽ за Y).
--
--   price_y = ceil(cost_usd * 90 * 1.09 * 1.15 / (2.37 * 0.905)) = ceil(cost * 52.8)
--
-- Почему пересчёт: прошлая формула (cost × 25 × 1.6) не знала про УСН 6%,
-- эквайринг 3,5% и FX — «маржа ×1.22» на деле была ×1.12, а с покупкой Y
-- в большом паке уходила ниже единицы. Ниже — только те позиции, где запас
-- стал меньше минимального; остальные цены формула подтвердила.
--
--   • lyria-3-pro:        4 → 6 Y  ($0.10: 12 ₽ при себестоимости 9,8 ₽)
--   • seedream-v4:        2 → 3 Y  ($0.05)
--   • nano-banana-2.1:    3 → 4 Y  ($0.059)
--   • gpt-image-2.5:      1 → 2 Y  ($0.02)
--   • flare / sunburst:   2 → 3 Y  ($0.049)
--   • gpt-image-2-vip:    2 → 3 Y  ($0.043)
--   • qwen-edit:          2 → 3 Y  ($0.04)
--   • tts-minimax-02-hd:  1 → 2 Y  ($0.025 за 200 символов)
--
-- Quote-модели (видео, звуки по секундам) оставляем с price_y = 0: у них цену
-- считает провайдер, наценку применяет ai-proxy (QUOTE_MARKUP = 2.2).

update ai_models as m
   set price_y = v.price_y,
       updated_at = now()
  from (
    values
      -- vibecode.moe: картинки
      ('vibecode', 'gpt-image-2',                1),
      ('vibecode', 'gpt-image-2.5',              2),
      ('vibecode', 'gpt-image-2.5-flare',        3),
      ('vibecode', 'gpt-image-2.5-sunburst',     3),
      ('vibecode', 'gpt-image-2-vip',            3),
      ('vibecode', 'nano-banana-2.1',            4),
      -- vibecode.moe: чат (2 Y у флагмана — решение о классе, не о себестоимости)
      ('vibecode', 'grok-4-6',                   1),
      ('vibecode', 'grok-4-7',                   2),
      -- Venice: картинки и правка
      ('venice',   'seedream-v4',                3),
      ('venice',   'qwen-edit-uncensored',       3),
      -- Venice: чат
      ('venice',   'venice-uncensored-1-2',      1),
      ('venice',   'e2ee-gemma-4-26b-a4b-uncensored-p', 1),
      ('venice',   'aion-labs-aion-3-5-mini',    1),
      -- Venice: озвучка (за 200 символов)
      ('venice',   'tts-inworld-1-5-max',        1),
      ('venice',   'tts-minimax-speech-02-hd',   2),
      ('venice',   'elevenlabs-tts-v4',          1),
      -- Venice: музыка
      ('venice',   'lyria-3-pro',                6)
  ) as v(provider, api_id, price_y)
 where m.provider = v.provider
   and m.api_id = v.api_id
   and m.price_unit not in ('video-quote', 'audio-quote')
   and m.price_y <> v.price_y;

-- Контрольный запрос для владельца (не меняет данные):
--   select provider, api_id, price_y, price_unit
--     from ai_models order by kind, sort_order;
