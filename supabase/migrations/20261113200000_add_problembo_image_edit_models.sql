-- Новые модели редактора Problembo (image-edit). Они не участвуют в
-- image-gen: прокси отправляет их в /image-edit/tasks с sourceImageFileIds.
-- ImageGPT v3.7 — новая (new), до 7 референсов; NSFW v2.7 — hot, до 2.
-- Цены: 3 Y и 4 Y — выше безубыточной цены при $0.05/$0.06 за правку.

insert into ai_models
  (kind, provider, api_id, display_label, rating, tier, price_y, price_unit, active, tags, sort_order)
values
  ('image-edit', 'problembo', 'image-gpt-v3.7', 'ImageGPT v3.7', 'adult', null, 3, 'edit', true,
   array['редактор', '18+', '7 референсов'], 10),
  ('image-edit', 'problembo', 'gpt-image-nsfw-2.7', 'ImageGPT NSFW v2.7', 'adult', null, 4, 'edit', true,
   array['редактор', '18+', '2 референса'], 20)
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

-- Контроль: select api_id, display_label, price_y from ai_models
-- where kind = 'image-edit' and provider = 'problembo' order by sort_order;
