-- Цены каталога = себестоимость провайдера × курс × наценка:
--   price_y = max(1, ceil(cost_usd * 25 * 1.6))
-- Себестоимости (факты из прайсов) живут в src/constants/modelCosts.ts,
-- формула — в src/constants/economy.ts (priceForCost).
--
-- Что меняется относительно текущего каталога:
--   • MiniMax Speech-02 HD: 2 → 1 Y. $0.025 за 200 символов при 1 Y = $0.04
--     даёт ×1.6, а 2 Y — уже ×3.2: зачем брать втрое, если можно в полтора.
--   • Nano Banana 2.1 (выключена): 2 → 3 Y. $0.059 за картинку требует
--     минимум 3 Y, иначе модель продаётся ниже формулы.
-- Остальные цены уже совпадают с формулой — их не трогаем.
--
-- Quote-модели (видео, звуки по секундам) остаются с price_y = 0: у них
-- цену считает провайдер, а наценку тарифа применяет ai-proxy
-- (PLAN_MARKUP: free 1.6 / yume 1.4 / pro 1.2).

update ai_models as m
   set price_y = v.price_y,
       updated_at = now()
  from (
    values
      -- vibecode.moe: картинки
      ('vibecode', 'gpt-image-2',                1),
      ('vibecode', 'gpt-image-2.5',              1),
      ('vibecode', 'gpt-image-2.5-flare',        2),
      ('vibecode', 'gpt-image-2.5-sunburst',     2),
      ('vibecode', 'gpt-image-2-vip',            2),
      ('vibecode', 'nano-banana-2.1',            3),
      -- vibecode.moe: чат
      ('vibecode', 'grok-4-6',                   1),
      ('vibecode', 'grok-4-7',                   1),
      -- Venice: картинки и правка
      ('venice',   'seedream-v4',                2),
      ('venice',   'qwen-edit-uncensored',       2),
      -- Venice: чат
      ('venice',   'venice-uncensored-1-2',      1),
      ('venice',   'e2ee-gemma-4-26b-a4b-uncensored-p', 1),
      ('venice',   'aion-labs-aion-3-5-mini',    1),
      -- Venice: озвучка (за 200 символов)
      ('venice',   'tts-inworld-1-5-max',        1),
      ('venice',   'tts-minimax-speech-02-hd',   1),
      ('venice',   'elevenlabs-tts-v4',          1),
      -- Venice: музыка
      ('venice',   'lyria-3-pro',                4)
  ) as v(provider, api_id, price_y)
 where m.provider = v.provider
   and m.api_id = v.api_id
   and m.price_unit not in ('video-quote', 'audio-quote')
   and m.price_y <> v.price_y;

-- Контрольный запрос для владельца (не меняет данные):
--   select provider, api_id, price_y, price_unit
--     from ai_models order by kind, sort_order;
