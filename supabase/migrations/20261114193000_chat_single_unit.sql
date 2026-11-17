-- Чат: одна единица квоты за сообщение, без «тяжёлых» моделей.
--
-- До этой миграции `wallet_spend_chat` читал `ai_models.quota_units`: Grok и
-- MiniMax списывали 3 единицы, DeepSeek — 2. Это было ограничение доступа,
-- а не цена: дорогая модель просто быстрее съедала бесплатную неделю.
--
-- Теперь единица квоты всегда одна. Если бесплатная неделя кончилась,
-- списывается `price_y` модели (1–2 Y), который посчитан по худшему
-- сценарию контекста и покрывает себестоимость. Купленные ранее пакеты
-- (`chat_paid`) продолжают работать, пока не закончатся: их не сжигаем.

create or replace function public.wallet_spend_chat(p_device text, p_api_id text)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  w user_wallets%rowtype;
  pv record;
  v_price integer;
  unlocked integer;
  week_left integer;
  from_week integer;
  cost integer;
  spend_id bigint;
begin
  perform wallet_ensure(p_device);
  select * into w from user_wallets where device_key = p_device for update;
  select * into pv from wallet_plan_values(w.plan);

  select coalesce(price_y, 1)
    into v_price
    from ai_models
   where kind = 'chat' and api_id = p_api_id and active
   limit 1;
  v_price := coalesce(v_price, 1);

  unlocked := least(pv.weekly_msgs, w.chat_unlocked);
  week_left := greatest(0, unlocked - w.chat_used);

  -- Бесплатная неделя: ровно одна единица, независимо от модели.
  if week_left + w.chat_paid >= 1 then
    from_week := least(1, week_left);
    update user_wallets
       set chat_used = chat_used + from_week,
           chat_paid = chat_paid - (1 - from_week),
           updated_at = now()
     where device_key = p_device;
    insert into wallet_chat_spends (device_key, units, cost_y, from_week, from_paid)
    values (p_device, 1, 0, from_week, 1 - from_week)
    returning id into spend_id;
    return jsonb_build_object(
      'ok', true, 'spendId', spend_id, 'costY', 0, 'units', 1,
      'fromWeek', from_week, 'fromPaid', 1 - from_week,
      'snapshot', wallet_snapshot(p_device)
    );
  end if;

  -- Сверх квоты: цена конкретной модели с учётом скидки тарифа.
  cost := greatest(1, round(v_price * (1 - pv.discount))::int);
  if w.balance < cost then
    return jsonb_build_object('ok', false, 'need', cost - w.balance, 'snapshot', wallet_snapshot(p_device));
  end if;
  update user_wallets
     set balance = balance - cost,
         earned = greatest(0, earned - cost),
         updated_at = now()
   where device_key = p_device;
  insert into wallet_chat_spends (device_key, units, cost_y, from_week, from_paid)
  values (p_device, 1, cost, 0, 0)
  returning id into spend_id;
  insert into wallet_events (device_key, amount, reason)
  values (p_device, cost, 'чат: сверх квоты');
  return jsonb_build_object(
    'ok', true, 'spendId', spend_id, 'costY', cost, 'units', 0,
    'fromWeek', 0, 'fromPaid', 0,
    'snapshot', wallet_snapshot(p_device)
  );
end;
$$;

revoke all on function public.wallet_spend_chat(text, text)
  from public, anon, authenticated;
grant execute on function public.wallet_spend_chat(text, text)
  to service_role;

comment on function public.wallet_spend_chat(text, text) is
  'Одно сообщение = 1 единица бесплатной квоты; сверх неё — price_y модели.';
