-- Потолок бесплатного подарка Y чата и месячное сгорание остатка.
--
-- Было: подарок 1 Y/день копился без потолка; на Free когда-то был потолок
-- 7 Y, но миграция с квотой подписки переписала wallet_claim и потеряла его.
--
-- Стало:
--   • бесплатный подарок копится до 7 / 15 / 25 Y на Free / Yume / Pro;
--   • в начале нового календарного месяца остаток подарка сгорает;
--   • купленный Y чата, welcome и квота подписки не сгорают: они лежат в
--     общем запасе, а gift_chat_kopecks — только бесплатная часть подарка.
--
-- Сгорание ленивое: при первом обращении к кошельку/чату в новом месяце.
-- Отдельного cron нет, как и у начисления квоты подписки.

begin;

alter table public.user_wallets
  add column if not exists gift_chat_kopecks integer not null default 0
    check (gift_chat_kopecks >= 0),
  add column if not exists gift_chat_month date;

comment on column public.user_wallets.gift_chat_kopecks is
  'Бесплатная часть Y чата (подарок). Не больше лимита тарифа; сгорает в начале месяца.';
comment on column public.user_wallets.gift_chat_month is
  'Месяц, к которому относится gift_chat_kopecks. При смене месяца подарок сгорает.';

alter table public.wallet_chat_charges
  add column if not exists from_gift_kopecks integer not null default 0
    check (from_gift_kopecks >= 0);

comment on column public.wallet_chat_charges.from_gift_kopecks is
  'Сколько копеек резерва взято из бесплатного подарка; остальное — из запаса без срока.';

/** Потолок подарка в копейках: Free 7 Y, Yume 15 Y, Pro 25 Y. */
create or replace function public.wallet_gift_cap_kopecks(p_plan text)
returns integer
language sql
immutable
as $$
  select case p_plan
    when 'pro' then 2500
    when 'yume' then 1500
    else 700
  end;
$$;

/**
 * Сбросить подарок при смене календарного месяца. Возвращает сгоревшие копейки.
 * Купленный Y, welcome и квота подписки лежат в chat_balance_kopecks и не
 * трогаются: вычитается только gift_chat_kopecks.
 */
create or replace function public.wallet_reset_gift_month(p_device text)
returns integer
language plpgsql
security definer
set search_path = public
as $$
declare
  w user_wallets%rowtype;
  burned integer;
begin
  perform wallet_ensure(p_device);
  select * into w from user_wallets where device_key = p_device for update;

  if w.gift_chat_month is not distinct from date_trunc('month', current_date)::date then
    return 0;
  end if;

  burned := least(
    greatest(0, w.gift_chat_kopecks),
    greatest(0, w.chat_balance_kopecks)
  );

  update user_wallets
     set chat_balance_kopecks = chat_balance_kopecks - burned,
         chat_balance = (chat_balance_kopecks - burned) / 100,
         gift_chat_kopecks = 0,
         gift_chat_month = date_trunc('month', current_date)::date,
         updated_at = now()
   where device_key = p_device;

  if burned > 0 then
    insert into wallet_events (device_key, amount, reason)
    values (p_device, burned / 100, 'сгорели неиспользованные Y чата за прошлый месяц');
  end if;

  return burned;
end;
$$;

revoke all on function public.wallet_reset_gift_month(text)
  from public, anon, authenticated;
revoke all on function public.wallet_gift_cap_kopecks(text)
  from public, anon, authenticated;

create or replace function public.wallet_snapshot(p_device text)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  w user_wallets%rowtype;
  gift_chat integer;
  subscription_chat_y integer;
  streak_now integer;
  chat_y numeric;
  gift_y numeric;
  paid_y numeric;
  gift_cap_y integer;
  gift_room_y integer;
  reset_at date;
begin
  perform wallet_ensure(p_device);
  perform wallet_reset_gift_month(p_device);
  perform wallet_accrue_subscription_chat(p_device);
  select * into w from user_wallets where device_key = p_device;

  gift_chat := 1;
  subscription_chat_y := case w.plan when 'pro' then 6 when 'yume' then 2 else 0 end;
  chat_y := round(w.chat_balance_kopecks / 100.0, 2);
  gift_y := round(w.gift_chat_kopecks / 100.0, 2);
  paid_y := round((w.chat_balance_kopecks - w.gift_chat_kopecks) / 100.0, 2);
  gift_cap_y := wallet_gift_cap_kopecks(w.plan) / 100;
  gift_room_y := greatest(0, gift_cap_y - gift_y);
  reset_at := (date_trunc('month', current_date) + interval '1 month')::date;

  streak_now := case
    when w.last_claim = current_date then greatest(1, w.streak)
    when w.last_claim = current_date - 1 then greatest(1, w.streak) + 1
    else 1
  end;

  return jsonb_build_object(
    'balance', w.balance,
    'chatBalance', chat_y,
    'chatBalanceKopecks', w.chat_balance_kopecks,
    'earned', w.earned,
    'plan', w.plan,
    'chat', jsonb_build_object(
      'day', current_date,
      'dayTotal', 0,
      'dayUsed', 0,
      'dayLeft', 0,
      'week', current_date,
      'weekTotal', 0,
      'weekUnlocked', 0,
      'weekLeft', 0,
      'used', 0,
      'paid', w.chat_paid,
      'balance', chat_y,
      'balanceKopecks', w.chat_balance_kopecks,
      'costDay', current_date,
      'costTotal', 0,
      'costUsed', 0,
      'costLeft', 0,
      -- Бесплатный подарок и всё остальное (паки + квота подписки + welcome).
      'giftY', gift_y,
      'giftCapY', gift_cap_y,
      'giftRoomY', gift_room_y,
      'giftResetAt', reset_at,
      'paidY', paid_y,
      -- Бесплатный бонус и автоматическая квота подписки.
      'subscriptionDailyY', subscription_chat_y,
      'dailyTotalY', gift_chat + subscription_chat_y,
      -- Всё доступное на чат: только накопленный запас.
      'total', chat_y
    ),
    'claim', jsonb_build_object(
      'ready', w.last_claim is distinct from current_date,
      'daysLeft', case when w.last_claim = current_date then 1 else 0 end,
      'nextY', 0,
      'dailyY', 0,
      'nextChatY', case when gift_room_y > 0 then gift_chat else 0 end,
      'dailyChatY', gift_chat,
      'subscriptionChatY', subscription_chat_y,
      'dailyTotalY', gift_chat + subscription_chat_y,
      'giftCapY', gift_cap_y,
      'giftRoomY', gift_room_y,
      'giftResetAt', reset_at,
      'dailyChatKopecks', 0,
      'imageReady', (w.gift_image_day = current_date and not w.gift_image_used),
      'imageUsed', (w.gift_image_day = current_date and w.gift_image_used),
      'streak', streak_now,
      'streakToday', w.last_claim = current_date,
      'yStalled', false,
      'chatStalled', false,
      'claimedToday', w.last_claim = current_date,
      -- Алиасы старого бандла.
      'nextMessages', case when gift_room_y > 0 then gift_chat else 0 end,
      'dailyMessages', gift_chat,
      'msgStalled', false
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
 * Ежедневный бесплатный бонус: 1 Y чата (до потолка тарифа) + картинка + стрик.
 * Квота подписки начисляется отдельно и автоматически, поэтому кнопка её не
 * выдаёт. Если потолок подарка уже набран, Y не начисляется, но картинка и
 * стрик остаются.
 */
create or replace function public.wallet_claim(p_device text)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  w user_wallets%rowtype;
  gift_chat integer := 1;
  subscription_chat_y integer;
  gift_kopecks integer;
  cap_kopecks integer;
  streak_now integer;
begin
  perform wallet_ensure(p_device);
  perform wallet_reset_gift_month(p_device);
  perform wallet_accrue_subscription_chat(p_device);
  select * into w from user_wallets where device_key = p_device for update;

  subscription_chat_y := case w.plan when 'pro' then 6 when 'yume' then 2 else 0 end;

  if w.last_claim = current_date then
    return jsonb_build_object(
      'ok', false,
      'reason', 'today',
      'snapshot', wallet_snapshot(p_device)
    );
  end if;

  cap_kopecks := wallet_gift_cap_kopecks(w.plan);
  gift_kopecks := least(
    gift_chat * 100,
    greatest(0, cap_kopecks - w.gift_chat_kopecks)
  );

  streak_now := case
    when w.last_claim = current_date - 1 then greatest(1, w.streak) + 1
    else 1
  end;

  update user_wallets
     set chat_balance_kopecks = chat_balance_kopecks + gift_kopecks,
         chat_balance = (chat_balance_kopecks + gift_kopecks) / 100,
         gift_chat_kopecks = gift_chat_kopecks + gift_kopecks,
         gift_chat_month = date_trunc('month', current_date)::date,
         streak = streak_now,
         last_claim = current_date,
         gift_image_day = current_date,
         gift_image_used = false,
         updated_at = now()
   where device_key = p_device;

  if gift_kopecks > 0 then
    insert into wallet_events (device_key, amount, reason)
    values (p_device, -(gift_kopecks / 100), 'ежедневный подарок: Y чата');
  end if;

  return jsonb_build_object(
    'ok', true,
    'grant', 0,
    'grantChatY', gift_kopecks / 100,
    'subscriptionChatY', subscription_chat_y,
    'dailyTotalY', gift_chat + subscription_chat_y,
    'grantImage', 1,
    'streak', streak_now,
    'snapshot', wallet_snapshot(p_device)
  );
end;
$$;

comment on function public.wallet_claim(text) is
  'Ежедневный подарок: картинка + 1 Y чата до потолка тарифа (7/15/25 Y) и стрик. Остаток подарка сгорает в начале месяца.';

/**
 * Резерв под реплику: только запас Y чата, без дневной квоты.
 * Сначала тратится бесплатный подарок, потом купленный/подписочный запас.
 */
create or replace function public.wallet_chat_reserve(
  p_device text,
  p_max_kopecks integer
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  w user_wallets%rowtype;
  requested integer;
  from_gift integer;
  charge_id bigint;
begin
  perform wallet_ensure(p_device);
  perform wallet_reset_gift_month(p_device);
  perform wallet_accrue_subscription_chat(p_device);
  select * into w from user_wallets where device_key = p_device for update;

  requested := greatest(1, least(coalesce(p_max_kopecks, 1), 100000));

  if w.chat_balance_kopecks < requested then
    return jsonb_build_object(
      'ok', false,
      'need', requested - greatest(0, w.chat_balance_kopecks),
      'snapshot', wallet_snapshot(p_device)
    );
  end if;

  from_gift := least(greatest(0, w.gift_chat_kopecks), requested);

  update user_wallets
     set chat_balance_kopecks = chat_balance_kopecks - requested,
         chat_balance = (chat_balance_kopecks - requested) / 100,
         gift_chat_kopecks = gift_chat_kopecks - from_gift,
         updated_at = now()
   where device_key = p_device;

  insert into wallet_chat_charges
    (device_key, reserved_kopecks, from_budget, from_chat, from_chat_kopecks, from_gift_kopecks)
  values
    (p_device, requested, 0, ceil(requested / 100.0)::integer, requested, from_gift)
  returning id into charge_id;

  return jsonb_build_object(
    'ok', true,
    'chargeId', charge_id,
    'reserved', requested,
    'fromBudget', 0,
    'fromChat', ceil(requested / 100.0)::integer,
    'fromChatKopecks', requested,
    'fromGiftKopecks', from_gift,
    'snapshot', wallet_snapshot(p_device)
  );
end;
$$;

/**
 * После ответа: списываем фактическую себестоимость, разницу возвращаем в
 * запас. Возврат бесплатного подарка кладём обратно в gift_chat_kopecks,
 * чтобы он не превратился в «вечный» Y.
 */
create or replace function public.wallet_chat_settle(
  p_device text,
  p_charge_id bigint,
  p_actual_kopecks integer
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  c wallet_chat_charges%rowtype;
  actual integer;
  refund integer;
  gift_refund integer;
begin
  perform wallet_ensure(p_device);
  select * into c from wallet_chat_charges
   where id = p_charge_id and device_key = p_device
   for update;
  if not found then
    return jsonb_build_object('ok', false, 'snapshot', wallet_snapshot(p_device));
  end if;
  if c.refunded or c.settled then
    return jsonb_build_object('ok', true, 'snapshot', wallet_snapshot(p_device));
  end if;

  actual := least(
    greatest(0, coalesce(p_actual_kopecks, 0)),
    c.reserved_kopecks
  );
  refund := greatest(0, c.reserved_kopecks - actual);
  -- Сколько подарка реально потрачено: сначала списывается подарок, затем
  -- остальной запас. Возвращаем только непотраченную часть подарка.
  gift_refund := greatest(
    0,
    greatest(0, c.from_gift_kopecks) - least(greatest(0, c.from_gift_kopecks), actual)
  );

  update user_wallets
     set chat_balance_kopecks = chat_balance_kopecks + refund,
         chat_balance = (chat_balance_kopecks + refund) / 100,
         gift_chat_kopecks = gift_chat_kopecks + gift_refund,
         updated_at = now()
   where device_key = p_device;

  update wallet_chat_charges
     set actual_kopecks = actual,
         settled = true
   where id = c.id;

  return jsonb_build_object(
    'ok', true,
    'actual', actual,
    'reserved', c.reserved_kopecks,
    'snapshot', wallet_snapshot(p_device)
  );
end;
$$;

/** Сбой провайдера: возвращаем весь резерв, включая бесплатный подарок. */
create or replace function public.wallet_chat_refund(
  p_device text,
  p_charge_id bigint
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  c wallet_chat_charges%rowtype;
  refund integer;
begin
  perform wallet_ensure(p_device);
  select * into c from wallet_chat_charges
   where id = p_charge_id and device_key = p_device
   for update;
  if not found or c.refunded or c.settled then
    return jsonb_build_object('ok', false, 'snapshot', wallet_snapshot(p_device));
  end if;

  refund := greatest(0, c.reserved_kopecks);

  update wallet_chat_charges
     set refunded = true,
         settled = true
   where id = c.id;

  update user_wallets
     set chat_balance_kopecks = chat_balance_kopecks + refund,
         chat_balance = (chat_balance_kopecks + refund) / 100,
         gift_chat_kopecks = gift_chat_kopecks + least(greatest(0, c.from_gift_kopecks), refund),
         updated_at = now()
   where device_key = p_device;

  return jsonb_build_object('ok', true, 'snapshot', wallet_snapshot(p_device));
end;
$$;

/** Сброс (админ): обнуляет оба баланса, подарок, стрик, квоту и бюджет. */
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
         chat_balance = 0,
         chat_balance_kopecks = 0,
         gift_chat_kopecks = 0,
         gift_chat_month = null,
         earned = 0,
         chat_used = 0,
         chat_unlocked = 0,
         chat_budget_day = null,
         chat_budget_used = 0,
         chat_budget_unlocked = 0,
         chat_cost_day = null,
         chat_cost_used = 0,
         chat_paid = 0,
         streak = 0,
         last_claim = null,
         last_msg_claim = null,
         gift_image_day = null,
         gift_image_used = false,
         welcome_given = true,
         updated_at = now()
   where device_key = p_device;
  delete from wallet_chat_spends where device_key = p_device;
  delete from wallet_chat_charges where device_key = p_device;
  delete from wallet_events where device_key = p_device;
  return jsonb_build_object('ok', true, 'snapshot', wallet_snapshot(p_device));
end;
$$;

commit;
