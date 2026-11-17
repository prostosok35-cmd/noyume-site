-- GPT Image 2.5 Flare стоит $0.06 за картинку: безубыточная цена — 4 Y,
-- а в каталоге было 3 Y. Из-за этого 100 Y и 300 Y на Pro при полной трате
-- на эту модель уходили ниже минимальной маржи 15%.
-- Цена самого действия уже поднималась до 4 Y в priceFor(), но каталог и
-- расчёт паков продолжали видеть 3 Y — выравниваем источник правды.

update ai_models
   set price_y = 4,
       updated_at = now()
 where provider = 'ofox'
   and api_id = 'openai/gpt-image-2.5-flare'
   and price_y < 4;

-- Контроль: select api_id, price_y from ai_models
-- where provider = 'ofox' and api_id = 'openai/gpt-image-2.5-flare';
