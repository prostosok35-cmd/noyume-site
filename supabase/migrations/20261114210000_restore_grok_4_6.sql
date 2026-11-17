-- Возврат Grok 4.6 в активный каталог.
--
-- 14.11.2026 модель временно выключили вместе с GPT-6 Luna и Claude Haiku 5.5,
-- посчитав её заменённой на Grok 4.7. В живом каталоге Ofox `x-ai/grok-4.6`
-- по-прежнему доступна и стоит столько же, сколько 4.7: $2.00 / $6.00 за 1M
-- токенов. Поэтому возвращаем её как отдельную премиум-модель за 2 Y.
--
-- `quota_units = 1` — историческое поле; новая формула цены его не читает,
-- но старые клиенты могут показывать число единиц.

insert into public.ai_models
  (kind, provider, api_id, display_label, rating, tier, price_y, price_unit, quota_units, active, tags, sort_order)
values
  ('chat', 'ofox', 'x-ai/grok-4.6', 'Grok 4.6', 'sfw', null, 2, 'message', 1, true,
   array['флагман', 'логика', 'xai'], 115)
on conflict (provider, api_id) do update set
  display_label = excluded.display_label,
  rating = excluded.rating,
  tier = excluded.tier,
  price_y = excluded.price_y,
  price_unit = excluded.price_unit,
  quota_units = excluded.quota_units,
  active = true,
  inactive_reason = null,
  tags = excluded.tags,
  sort_order = excluded.sort_order,
  updated_at = now();

-- Белый список старых клиентов: не затираем существующие записи.
update public.ai_settings
   set allowed_models =
     coalesce(allowed_models, '{}'::text[]) || array['x-ai/grok-4.6|Grok 4.6||2']
 where id = true
   and not exists (
     select 1
       from unnest(coalesce(allowed_models, '{}'::text[])) as entry
      where split_part(entry, '|', 1) = 'x-ai/grok-4.6'
   );

-- Контроль после применения:
-- select api_id, display_label, price_y, active
-- from public.ai_models where api_id in ('x-ai/grok-4.6', 'x-ai/grok-4.7');
