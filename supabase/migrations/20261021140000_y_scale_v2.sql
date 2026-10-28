-- Экономика Y v2: ценность Y поднята в 20 раз (1 Y = $0.04 вместо $0.002).
-- Цены каталога делятся на 20 с округлением вверх (минимум 1 Y), чтобы
-- ценники были короткими и читаемыми: картинка 2 Y, видео 30 Y, музыка 4 Y.
-- Балансы пользователей пересчитывает клиент (YumeContext, LS-версия).

update ai_models
   set price_y = greatest(1, ceil(price_y / 20.0)::int)
 where price_y > 0;

-- Ярусные гейты подписки: премиум-инструменты открывает тариф, обычные
-- модели остаются доступны всем (дорогие никто не скрывает — они за Y).
update ai_models set tier = 'yume'
 where provider = 'venice'
   and kind in ('video', 'music', 'image-edit');

update ai_models set tier = 'yumePro'
 where provider = 'venice'
   and kind = 'video'
   and api_id like 'minimax-h3-enhanced-%';

-- Базовые инструменты — без гейта.
update ai_models set tier = null
 where kind in ('chat', 'image', 'tts', 'sfx');
