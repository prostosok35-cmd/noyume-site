-- Vibecode: видео и музыка + возврат Ofox в чат.
--
-- 17.11.2026 владелец попросил не убирать Ofox совсем: Vibecode — основной
-- провайдер, но Ofox остаётся вторым мнением и резервом. Строки чата Ofox
-- были выключены миграцией vibecode_catalog; включаем обратно. Health-check
-- сам покрасит их красным, если баланс Ofox всё ещё пуст.
--
-- Видео Vibecode идёт через /v1/media/tasks, цена зависит от разрешения и
-- длительности, поэтому price_unit = 'video-quote' (цена в Y считается до
-- генерации в ai-proxy). Музыка — фикс за трек, price_y посчитан от
-- себестоимости $0.60 / $0.80 по формуле priceForCost.

update public.ai_models
   set active = true,
       inactive_reason = null,
       updated_at = now()
 where provider = 'ofox'
   and kind = 'chat';

insert into public.ai_models
  (kind, provider, api_id, display_label, rating, tier, price_y, price_unit, active, tags, sort_order)
values
  ('video', 'vibecode', 'seedance-2.0-mini', 'Seedance 2.0 Mini', 'sfw', null, 0, 'video-quote', true, array['seedance', 'быстро', 'эконом'], 10),
  ('video', 'vibecode', 'seedance-2.0-fast', 'Seedance 2.0 Fast', 'sfw', null, 0, 'video-quote', true, array['seedance', 'быстро'], 20),
  ('video', 'vibecode', 'seedance-2.0', 'Seedance 2.0', 'sfw', null, 0, 'video-quote', true, array['seedance', '1080p'], 30),
  ('video', 'vibecode', 'seedance-2.5', 'Seedance 2.5', 'sfw', null, 0, 'video-quote', true, array['seedance', 'кино', 'до 30 с'], 40),
  ('video', 'vibecode', 'minimax-h3', 'MiniMax H3', 'sfw', null, 0, 'video-quote', true, array['minimax', '2k'], 50),
  ('video', 'vibecode', 'happyhorse-1.1', 'HappyHorse 1.1', 'sfw', null, 0, 'video-quote', true, array['happyhorse', '1080p'], 60),
  ('video', 'vibecode', 'happyhorse-1.0', 'HappyHorse 1.0', 'sfw', null, 0, 'video-quote', true, array['happyhorse', '720p'], 70),
  ('video', 'vibecode', 'wan-3.0', 'Wan 3.0', 'sfw', null, 0, 'video-quote', true, array['wan', '1080p'], 80),
  ('video', 'vibecode', 'wan-3.0-prime', 'Wan 3.0 Prime', 'sfw', null, 0, 'video-quote', true, array['wan', 'премиум'], 90),
  ('video', 'vibecode', 'grok-imagine-video-1.5', 'Grok Imagine Video 1.5', 'sfw', null, 0, 'video-quote', true, array['grok', '720p'], 100),
  ('video', 'vibecode', 'kling-3.0', 'Kling 3.0', 'sfw', null, 0, 'video-quote', true, array['kling', 'премиум'], 110),
  ('music', 'vibecode', 'suno-v4.5', 'Suno v4.5', 'sfw', null, 32, 'music-gen', true, array['suno', 'музыка', 'трек'], 10),
  ('music', 'vibecode', 'suno-v6', 'Suno v6', 'sfw', null, 43, 'music-gen', true, array['suno', 'музыка', 'новое'], 20)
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

-- Контроль:
-- select provider, kind, count(*) from ai_models where active group by 1,2 order by 1,2;
