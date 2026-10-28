-- Чат: цена растёт с классом модели, чтобы выбор модели был денежным решением.
-- Базовые (grok-4-6, venice-uncensored, e2ee-gemma, aion-mini) — 1 Y,
-- флагман (grok-4-7) — 2 Y. В пределах дневной квоты сообщения бесплатны,
-- поэтому это касается только «сверх квоты» и не бьёт по обычной переписке.
--
-- Себестоимость сообщения у grok-4-7 та же, что у grok-4-6 (~$0.0003), так что
-- 2 Y — это про качество и позиционирование, а не про издержки: маржа ×30
-- в любом случае. Задача — чтобы «взять модель получше» стоило осознанно.

update ai_models as m
   set price_y = v.price_y,
       updated_at = now()
  from (
    values
      ('vibecode', 'grok-4-7', 2),
      ('vibecode', 'grok-4-6', 1)
  ) as v(provider, api_id, price_y)
 where m.provider = v.provider
   and m.api_id = v.api_id
   and m.kind = 'chat'
   and m.price_y <> v.price_y;

-- Контроль: цены чата по классу.
--   select provider, api_id, price_y from ai_models where kind = 'chat' order by price_y desc;
