-- Suno: цена по текущему минимальному Y 2,60 ₽, а не по историческому 2,37.
--
-- v4.5: ceil(0.60 * 90 * 1.06 * 1.03 * 1.15 / (2.60 * 0.905)) = 29 Y
-- v6:   ceil(0.80 * 90 * 1.06 * 1.03 * 1.15 / (2.60 * 0.905)) = 39 Y
--
-- На входном пакете 29 Y = 87 ₽, 39 Y = 117 ₽; на крупном — 75,40/101,40 ₽.
-- Формула и константа MUSIC_PRICE_FLOOR_RATE_RUB — в
-- supabase/functions/_shared/economy.ts.

update public.ai_models
   set price_y = case api_id
     when 'suno-v4.5' then 29
     when 'suno-v6' then 39
   end,
   updated_at = now()
 where provider = 'vibecode'
   and api_id in ('suno-v4.5', 'suno-v6');
