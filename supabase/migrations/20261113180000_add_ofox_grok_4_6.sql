-- Grok 4.6 у Ofox: x-ai/grok-4.6, $2.00/$6.00 за 1M токенов
-- (Ofox, 11.11.2026). Себестоимость реплики ≈ $0.005 (1K входа + 500 выхода),
-- поэтому 2 Y покрывают её с запасом даже на самом дешёвом курсе Y.
-- sort_order 65 — между DeepSeek V4.1 Flash (60) и MiniMax M3 (70).

insert into ai_models
  (kind, provider, api_id, display_label, rating, tier, price_y, price_unit, active, tags, sort_order)
values
  ('chat', 'ofox', 'x-ai/grok-4.6', 'Grok 4.6', 'sfw', null, 2, 'message', true,
   array['рассуждения', 'xai', 'премиум'], 65)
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

-- Белый список старых клиентов: добавляем запись, не затирая остальные.
-- Новый UI читает ai_models, но старые сборки ходят через ai_settings.
update ai_settings
   set allowed_models =
     coalesce(allowed_models, '{}'::text[]) || array['x-ai/grok-4.6|Grok 4.6||2']
 where id = true
   and not exists (
     select 1
       from unnest(coalesce(allowed_models, '{}'::text[])) as entry
      where split_part(entry, '|', 1) = 'x-ai/grok-4.6'
   );
