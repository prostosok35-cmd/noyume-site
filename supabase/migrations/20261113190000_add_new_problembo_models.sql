-- Новые актуальные модели Problembo (ноябрь 2026). Берём только те, что
-- есть в API-каталоге провайдера и совместимы с текущим прокси:
--   • image-gen: отправляем imageCount=1, поэтому mj8-2 (минимум 4 кадра)
--     сюда не входит; старые/deprecated версии не добавляем;
--   • video: framy_v2.0 совместим с video-gen/tasks и уже есть в
--     VIDEO_USD_PER_SECOND; wildclips_v4.6_long требует multiSegmentPrompt,
--     momentflow_v5.2 считает цену за генерацию, а не за секунду.

insert into ai_models
  (kind, provider, api_id, display_label, rating, tier, price_y, price_unit, active, tags, sort_order)
values
  ('image', 'problembo', 'velvet-render-v5', 'Velvet Render v5.1', 'adult', null, 3, 'image', true,
   array['фотореализм', '18+', 'hot'], 5),
  ('image', 'problembo', 'studio-vision-3.8', 'Studio Vision v3.8', 'adult', null, 3, 'image', true,
   array['фотореализм', '18+', 'свет'], 15),
  ('image', 'problembo', 'openai-gpt-image-2-generate', 'OpenAI Image 2.5', 'sfw', null, 3, 'image', true,
   array['openai', 'текст', 'детали'], 85),
  ('image', 'problembo', 'grok-imagine-image-generate', 'Grok Imagine 2', 'sfw', null, 3, 'image', true,
   array['xai', 'фотореализм', 'текст'], 90),
  ('image', 'problembo', 'Manga Master v4', 'Manga Master v4', 'sfw', null, 3, 'image', true,
   array['манга', 'аниме', 'фурри'], 110),
  ('video', 'problembo', 'framy_v2.0', 'Framy v2.0', 'sfw', null, 0, 'video-quote', true,
   array['видео', '1080p', 'новое'], 35)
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

-- Контроль: select kind, api_id, display_label, price_y from ai_models
-- where provider = 'problembo' and active order by kind, sort_order;
