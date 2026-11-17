-- DeepSeek V4.1 Flash 1017 — релиз 17.10.2026, есть в живом каталоге Ofox.
-- Ставки те же, что у базовой V4.1 Flash: $0.30/$1.20 за 1M токенов.
-- Цена 1 Y: одно сообщение (10K входа + 1.2K выхода) стоит ~$0.0044, что
-- укладывается в минимальную маржу после налога, эквайринга и FX.
--
-- Старую v4.1-flash не выключаем: на неё ссылаются сохранённые диалоги, а
-- провайдер её пока отдаёт. Новая версия просто появляется рядом в списке.

insert into public.ai_models
  (kind, provider, api_id, display_label, rating, tier, price_y, price_unit,
   quota_units, active, tags, sort_order)
values
  ('chat', 'ofox', 'deepseek/deepseek-v4.1-flash-1017',
   'DeepSeek V4.1 Flash 1017', 'sfw', null, 1, 'message',
   1, true, array['рассуждения', 'умный', 'новая версия'], 95)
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

-- Белый список для старых клиентов: добавляем один раз, не дублируя.
update public.ai_settings
   set allowed_models = array_append(
     allowed_models,
     'deepseek/deepseek-v4.1-flash-1017|DeepSeek V4.1 Flash 1017||1'
   )
 where id = true
   and not ('deepseek/deepseek-v4.1-flash-1017|DeepSeek V4.1 Flash 1017||1' = any(allowed_models));
