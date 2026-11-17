-- Чат: единый недельный Y-бюджет вместо счётчика сообщений.
--
-- Было: 30/40/60 сообщений в неделю, любая модель — одна единица. Дешёвая
-- модель за 1 Y и флагман за 2 Y съедали квоту одинаково, поэтому дорогая
-- модель стоила сайту до 3,14 ₽, а бесплатная неделя — до 410 ₽/мес.
--
-- Стало: 30/40/60 Y в неделю (значения тарифов не меняются, меняется единица).
-- Реплика списывает из бюджета свою цену `price_y`: 1 Y у базовой модели,
-- 2 Y у флагмана. Если бюджета не хватает — списывается Y с баланса.
-- Старые купленные сообщения (`chat_paid`) остаются: одна единица = одна
-- реплика любой модели, пока не закончатся.
--
-- Старые колонки `chat_used`/`chat_unlocked` не удаляем: они хранят историю
-- прошлых недель и нужны для совместимости. Новые расчёты идут только через
-- `chat_budget_used`/`chat_budget_unlocked`.

alter table public.user_wallets
  add column if not exists chat_budget_used integer not null default 0
    check (chat_budget_used >= 0),
  add column if not exists chat_budget_unlocked integer not null default 0
    check (chat_budget_unlocked >= 0);

comment on column public.user_wallets.chat_budget_used is
  'Сколько Y недельного бюджета чата уже потрачено.';
comment on column public.user_wallets.chat_budget_unlocked is
  'Сколько Y недельного бюджета открыто ежедневным забором.';

alter table public.wallet_chat_spends
  add column if not exists from_budget_y integer not null default 0
    check (from_budget_y >= 0);

comment on column public.wallet_chat_spends.from_budget_y is
  'Сколько Y вернуть в недельный бюджет чата при откате; 0 — списание из баланса или старого пака.';

-- Новое поле weekly_chat_y. Сигнатуру с OUT-параметрами нельзя расширить
-- через create or replace, поэтому пересоздаём функцию и сразу возвращаем
-- права service_role.
drop function if exists public.wallet_plan_values(text);
create function public.wallet_plan_values(
  p_plan text,
  out weekly_y integer,
  out weekly_msgs integer,
  out weekly_chat_y integer,
  out cap integer,
  out discount numeric
)
language sql
immutable
as $$
  select
    case p_plan when 'pro' then 20 when 'yume' then 10 else 10 end,
    case p_plan when 'pro' then 60 when 'yume' then 40 else 30 end,
    case p_plan when 'pro' then 60 when 'yume' then 40 else 30 end,
    case p_plan when 'pro' then 40 when 'yume' then 25 else 15 end,
    case p_plan when 'pro' then 0.15 when 'yume' then 0.10 else 0 end;
$$;

comment on function public.wallet_plan_values(text) is
  'Лимиты тарифа: Y, старые сообщения (для истории), Y-бюджет чата, потолок и скидка.';

revoke all on function public.wallet_plan_values(text) from public, anon, authenticated;
grant execute on function public.wallet_plan_values(text) to service_role;

-- Мягкая миграция текущей недели: старые единицы уже равны Y по номиналу,
-- поэтому переносим их как есть. Потраченное не может быть больше открытого.
update public.user_wallets w
   set chat_budget_unlocked = least(
         case w.plan when 'pro' then 60 when 'yume' then 40 else 30 end,
         greatest(0, w.chat_unlocked)
       ),
       chat_budget_used = least(
         least(
           case w.plan when 'pro' then 60 when 'yume' then 40 else 30 end,
           greatest(0, w.chat_unlocked)
         ),
         greatest(0, w.chat_used)
       )
 where w.chat_week = public.wallet_week_key();

-- Новый кошелёк и новая неделя: обнуляем и старые, и новые счётчики.
create or replace function public.wallet_ensure(p_device text)
returns void
language plpgsql
security definer
set search_path = public
as $$
begin
  insert into user_wallets (device_key) values (p_device)
    on conflict (device_key) do nothing;

  update user_wallets
     set balance = balance + 10,
         earned = earned + 10,
         welcome_given = true,
         updated_at = now()
   where device_key = p_device and welcome_given = false;

  update user_wallets
     set earned = least(earned, balance)
   where device_key = p_device;

  update user_wallets
     set chat_week = wallet_week_key(),
         chat_used = 0,
         chat_unlocked = 0,
         chat_budget_used = 0,
         chat_budget_unlocked = 0,
         last_msg_claim = null,
         updated_at = now()
   where device_key = p_device
     and chat_week is distinct from wallet_week_key();
end;
$$;

/** Снимок кошелька: бюджет чата в Y и дневная доля забора. */
create or replace function public.wallet_snapshot(p_device text)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  w user_wallets%rowtype;
  pv record;
  d integer;
  unlocked integer;
  week_left integer;
  daily_y integer;
  daily_chat_y integer;
  y_grant integer;
  chat_grant integer;
begin
  perform wallet_ensure(p_device);
  select * into w from user_wallets where device_key = p_device;
  select * into pv from wallet_plan_values(w.plan);

  d := extract(isodow from current_date)::int - 1; -- 0 = понедельник
  unlocked := least(pv.weekly_chat_y, w.chat_budget_unlocked);
  week_left := greatest(0, unlocked - w.chat_budget_used);

  -- Дневные доли weekly_y / weekly_chat_y: cumulative(round), как в клиенте.
  daily_y := round(pv.weekly_y * (d + 1) / 7.0)::int
           - case when d > 0 then round(pv.weekly_y * d / 7.0)::int else 0 end;
  daily_chat_y := round(pv.weekly_chat_y * (d + 1) / 7.0)::int
                - case when d > 0 then round(pv.weekly_chat_y * d / 7.0)::int else 0 end;

  y_grant := case
    when w.last_claim = current_date then 0
    else least(daily_y, greatest(0, pv.cap - w.earned))
  end;
  chat_grant := case
    when w.last_msg_claim = current_date then 0
    else least(daily_chat_y, greatest(0, pv.weekly_chat_y - w.chat_budget_unlocked))
  end;

  return jsonb_build_object(
    'balance', w.balance,
    'earned', w.earned,
    'plan', w.plan,
    'chat', jsonb_build_object(
      'week', wallet_week_key(),
      'used', w.chat_budget_used,
      'paid', w.chat_paid,
      'weekTotal', pv.weekly_chat_y,
      'weekUnlocked', unlocked,
      'weekLeft', week_left,
      -- Оставлено для старых клиентов: это уже не «всего единиц», а бюджет.
      'total', week_left
    ),
    'claim', jsonb_build_object(
      'ready', y_grant > 0 or chat_grant > 0,
      'daysLeft', case when y_grant > 0 or chat_grant > 0 then 0 else 1 end,
      'nextY', y_grant,
      'dailyY', daily_y,
      'nextChatY', chat_grant,
      'dailyChatY', daily_chat_y,
      'yStalled', w.last_claim is distinct from current_date and y_grant <= 0,
      'chatStalled', w.last_msg_claim is distinct from current_date and chat_grant <= 0,
      'claimedToday', w.last_claim = current_date and w.last_msg_claim = current_date,
      -- Алиасы на один релиз: старый бандл не должен показывать «+0».
      'nextMessages', chat_grant,
      'dailyMessages', daily_chat_y,
      'msgStalled', w.last_msg_claim is distinct from current_date and chat_grant <= 0
    ),
    'history', coalesce((
      select jsonb_agg(jsonb_build_object('amount', e.amount, 'reason', e.reason, 'at', e.at))
        from (
          select amount, reason, at
            from wallet_events
           where device_key = p_device
           order by at desc
           limit 30
        ) e
    ), '[]'::jsonb)
  );
end;
$$;

/**
 * Дневная награда: Y и дневная доля Y-бюджета чата.
 * Карманы закрываются раздельно, чтобы потолок Y не блокировал чат.
 */
create or replace function public.wallet_claim(p_device text)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  w user_wallets%rowtype;
  pv record;
  d integer;
  daily_y integer;
  daily_chat_y integer;
  y_grant integer;
  chat_grant integer;
begin
  perform wallet_ensure(p_device);
  select * into w from user_wallets where device_key = p_device for update;
  select * into pv from wallet_plan_values(w.plan);
  d := extract(isodow from current_date)::int - 1;

  daily_y := round(pv.weekly_y * (d + 1) / 7.0)::int
           - case when d > 0 then round(pv.weekly_y * d / 7.0)::int else 0 end;
  daily_chat_y := round(pv.weekly_chat_y * (d + 1) / 7.0)::int
                - case when d > 0 then round(pv.weekly_chat_y * d / 7.0)::int else 0 end;

  y_grant := case
    when w.last_claim = current_date then 0
    else least(daily_y, greatest(0, pv.cap - w.earned))
  end;
  chat_grant := case
    when w.last_msg_claim = current_date then 0
    else least(daily_chat_y, greatest(0, pv.weekly_chat_y - w.chat_budget_unlocked))
  end;

  if y_grant <= 0 and chat_grant <= 0 then
    return jsonb_build_object(
      'ok', false,
      'reason', case
        when w.last_claim = current_date and w.last_msg_claim = current_date then 'today'
        when w.last_claim is distinct from current_date then 'stalled'
        else 'messages_done'
      end,
      'snapshot', wallet_snapshot(p_device)
    );
  end if;

  update user_wallets
     set balance = balance + y_grant,
         earned = earned + y_grant,
         chat_budget_unlocked = least(
           pv.weekly_chat_y,
           chat_budget_unlocked + chat_grant
         ),
         last_claim = case when y_grant > 0 then current_date else last_claim end,
         last_msg_claim = case when chat_grant > 0 then current_date else last_msg_claim end,
         updated_at = now()
   where device_key = p_device;

  if y_grant > 0 then
    insert into wallet_events (device_key, amount, reason)
    values (p_device, -y_grant, 'дневная награда');
  end if;

  return jsonb_build_object(
    'ok', true,
    'grant', y_grant,
    'grantChatY', chat_grant,
    -- Алиас для старого бандла.
    'grantMessages', chat_grant,
    'snapshot', wallet_snapshot(p_device)
  );
end;
$$;

/**
 * Списание реплики чата.
 *
 * 1) недельный Y-бюджет — если в нём есть полная цена модели;
 * 2) старое купленное сообщение — одна единица закрывает любую модель;
 * 3) баланс Y — цена модели с учётом скидки тарифа.
 *
 * Цена приходит из ai_models, а не от клиента: флагман нельзя отправить как
 * дешёвую модель. Возврат идёт ровно в тот карман, откуда списали.
 */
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

  unlocked := least(pv.weekly_chat_y, w.chat_budget_unlocked);
  week_left := greatest(0, unlocked - w.chat_budget_used);

  -- 1. Полная цена помещается в недельный бюджет.
  if week_left >= v_price then
    update user_wallets
       set chat_budget_used = chat_budget_used + v_price,
           updated_at = now()
     where device_key = p_device;
    insert into wallet_chat_spends
      (device_key, units, cost_y, from_week, from_paid, from_budget_y)
    values (p_device, v_price, 0, 0, 0, v_price)
    returning id into spend_id;
    return jsonb_build_object(
      'ok', true, 'spendId', spend_id, 'costY', 0, 'units', v_price,
      'fromBudgetY', v_price, 'fromWeek', 0, 'fromPaid', 0,
      'snapshot', wallet_snapshot(p_device)
    );
  end if;

  -- 2. Старый купленный пакет: одна единица = одна реплика.
  if w.chat_paid >= 1 then
    update user_wallets
       set chat_paid = chat_paid - 1,
           updated_at = now()
     where device_key = p_device;
    insert into wallet_chat_spends
      (device_key, units, cost_y, from_week, from_paid, from_budget_y)
    values (p_device, 1, 0, 0, 1, 0)
    returning id into spend_id;
    return jsonb_build_object(
      'ok', true, 'spendId', spend_id, 'costY', 0, 'units', 1,
      'fromBudgetY', 0, 'fromWeek', 0, 'fromPaid', 1,
      'snapshot', wallet_snapshot(p_device)
    );
  end if;

  -- 3. Сверх бюджета — с баланса по цене модели.
  cost := greatest(1, round(v_price * (1 - pv.discount))::int);
  if w.balance < cost then
    return jsonb_build_object(
      'ok', false, 'need', cost - w.balance,
      'snapshot', wallet_snapshot(p_device)
    );
  end if;
  update user_wallets
     set balance = balance - cost,
         earned = greatest(0, earned - cost),
         updated_at = now()
   where device_key = p_device;
  insert into wallet_chat_spends
    (device_key, units, cost_y, from_week, from_paid, from_budget_y)
  values (p_device, 1, cost, 0, 0, 0)
  returning id into spend_id;
  insert into wallet_events (device_key, amount, reason)
  values (p_device, cost, 'чат: сверх бюджета');
  return jsonb_build_object(
    'ok', true, 'spendId', spend_id, 'costY', cost, 'units', 1,
    'fromBudgetY', 0, 'fromWeek', 0, 'fromPaid', 0,
    'snapshot', wallet_snapshot(p_device)
  );
end;
$$;

/** Возврат: восстанавливает бюджет, старый пакет или баланс по квитанции. */
create or replace function public.wallet_refund_chat(p_device text, p_spend_id bigint)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  s wallet_chat_spends%rowtype;
begin
  perform wallet_ensure(p_device);
  select * into s from wallet_chat_spends
   where id = p_spend_id and device_key = p_device
   for update;
  if not found or s.refunded then
    return jsonb_build_object('ok', false, 'snapshot', wallet_snapshot(p_device));
  end if;
  update wallet_chat_spends set refunded = true where id = s.id;

  if s.cost_y > 0 then
    update user_wallets
       set balance = balance + s.cost_y,
           updated_at = now()
     where device_key = p_device;
    insert into wallet_events (device_key, amount, reason)
    values (p_device, -s.cost_y, 'возврат: чат');
  else
    update user_wallets
       set chat_budget_used = greatest(0, chat_budget_used - s.from_budget_y),
           chat_paid = chat_paid + s.from_paid,
           updated_at = now()
     where device_key = p_device;
  end if;
  return jsonb_build_object('ok', true, 'snapshot', wallet_snapshot(p_device));
end;
$$;

/** Сброс (админ): обнуляет баланс и оба счётчика бюджета. */
create or replace function public.wallet_reset(p_device text)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
begin
  perform wallet_ensure(p_device);
  update user_wallets
     set balance = 0,
         earned = 0,
         chat_used = 0,
         chat_unlocked = 0,
         chat_budget_used = 0,
         chat_budget_unlocked = 0,
         chat_paid = 0,
         last_claim = null,
         last_msg_claim = null,
         welcome_given = true,
         updated_at = now()
   where device_key = p_device;
  delete from wallet_chat_spends where device_key = p_device;
  delete from wallet_events where device_key = p_device;
  return jsonb_build_object('ok', true, 'snapshot', wallet_snapshot(p_device));
end;
$$;

revoke all on function public.wallet_snapshot(text) from public, anon, authenticated;
revoke all on function public.wallet_claim(text) from public, anon, authenticated;
revoke all on function public.wallet_spend_chat(text, text) from public, anon, authenticated;
revoke all on function public.wallet_refund_chat(text, bigint) from public, anon, authenticated;
revoke all on function public.wallet_reset(text) from public, anon, authenticated;
grant execute on function public.wallet_snapshot(text) to service_role;
grant execute on function public.wallet_claim(text) to service_role;
grant execute on function public.wallet_spend_chat(text, text) to service_role;
grant execute on function public.wallet_refund_chat(text, bigint) to service_role;
grant execute on function public.wallet_reset(text) to service_role;

comment on function public.wallet_spend_chat(text, text) is
  'Списывает price_y модели из недельного Y-бюджета; остаток — старый пакет или баланс Y.';
