-- Гарантируем, что текстовые модели Venice есть в каталоге и включены.
--
-- Симптом: в чате студии виден только Vibecode. Причина — модели Venice
-- приезжали миграцией каталога, которая на части сред не применялась (или
-- строки были выключены вручную в админке). Здесь идемпотентный upsert:
-- если строки нет — создаём, если есть — включаем и возвращаем цену по формуле.
--
-- Все три модели — uncensored, поэтому rating 'adult': в интерфейсе они
-- помечены 18+ и открываются после включения взрослого режима. Цена — 1 Y
-- за сообщение (aion-mini тоже 1 Y: ceiling себестоимости даёт ровно единицу).

insert into ai_models (
  kind, provider, api_id, display_label, rating, tier, price_y, price_unit,
  active, inactive_reason, tags, sort_order
) values
  ('chat','venice','venice-uncensored-1-2',
   'Venice Uncensored 1.2','adult',null,1,'message',
   true,null,array['эконом','rp','18+'],110),
  ('chat','venice','e2ee-gemma-4-26b-a4b-uncensored-p',
   'Gemma 4 26B E2EE Uncensored','adult',null,1,'message',
   true,null,array['эконом','rp','18+','приватный e2ee'],120),
  ('chat','venice','aion-labs-aion-3-5-mini',
   'Aion 3.5 Mini','adult',null,1,'message',
   true,null,array['rp','качество','18+'],130)
on conflict (provider, api_id) do update set
  kind = 'chat',
  display_label = excluded.display_label,
  rating = excluded.rating,
  price_unit = 'message',
  price_y = excluded.price_y,
  active = true,
  inactive_reason = null,
  updated_at = now();

-- Контроль для владельца (не меняет данные):
--   select provider, api_id, display_label, price_y, active, rating
--     from ai_models where kind = 'chat' order by provider, sort_order;
