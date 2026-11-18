-- Два кошелька Y: генерация и чат + один ежедневный подарок со стриком.
--
-- Было: один balance на всё. Чат сверх недельного бюджета списывал Y из того
-- же кошелька, поэтому «подарок на чат» и «Y на генерацию» были одним числом,
-- а дорогая реплика могла съесть деньги, отложенные на картинки.
--
-- Стало:
--   • balance       — Y генерации (студия). Только на картинки/видео/озвучку.
--   • chat_balance  — купленный Y чата. Только на реплики, не сгорает.
--   • chat_budget_* — бесплатный недельный лимит чата: открывается ежедневным
--                     подарком и сгорает в понедельник.
--
-- Один подарок = Y генерации + Y чата + стрик. Кнопка одна, дата одна
-- (last_claim), поэтому «заход» и «стрик» больше не два разных механизма.
-- Суммы подобраны так, чтобы бесплатный подарок был заметным, но потолок
-- заработанных Y и недельный лимит чата не давали фармить бесконечно:
--   Free  2 Y + 8 Y чата в день  (14 / 56 в неделю)
--   Yume  3 Y + 12 Y чата в день (21 / 84 в неделю)
--   Pro   5 Y + 20 Y чата в день (35 / 140 в неделю)

alter table public.user_wallets
  add column if not exists chat_balance integer not null default 0
    check (chat_balance >= 0),
  add column if not exists streak integer not null default 0
    check (streak >= 0);

comment on column public.user_wallets.chat_balance is
  'Купленный Y чата: не сгорает и тратится только на реплики после бесплатного недельного лимита.';
comment on column public.user_wallets.streak is
  'Сколько дней подряд забирали ежедневный подарок (обновляется вместе с last_claim).';

alter table public.wallet_chat_spends
  add column if not exists from_chat_balance integer not null default 0
    check (from_chat_balance >= 0);

comment on column public.wallet_chat_spends.from_chat_balance is
  'Сколько Y вернуть в купленный кошелёк чата при откате; 0 — списание из бюджета или старого пака.';

-- Сигнатуру с OUT-параметрами нельзя расширить через create or replace,
-- поэтому пересоздаём функцию и сразу возвращаем права service_role.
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
    case p_plan when 'pro' then 35 when 'yume' then 21 else 14 end,
    case p_plan when 'pro' then 140 when 'yume' then 84 else 56 end,
    case p_plan when 'pro' then 140 when 'yume' then 84 else 56 end,
    case p_plan when 'pro' then 40 when 'yume' then 25 else 15 end,
    case p_plan when 'pro' then 0.15 when 'yume' then 0.10 else 0 end;
$$;

comment on function public.wallet_plan_values(text) is
  'Лимиты тарифа: Y генерации, Y чата в неделю (weekly_msgs — старый алиас), потолок и скидка.';

revoke all on function public.wallet_plan_values(text) from public, anon, authenticated;
grant execute on function public.wallet_plan_values(text) to service_role;

-- Welcome: 10 Y генерации + 20 Y чата. Это разовый подарок, а не недельный
-- пакет, поэтому в потолок earned он не входит.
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
         chat_balance = chat_balance + 20,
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

/** Снимок: оба баланса, недельный лимит чата, подарок, стрик и история. */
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
  streak_now integer;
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
    when w.last_claim = current_date then 0
    else least(daily_chat_y, greatest(0, pv.weekly_chat_y - w.chat_budget_unlocked))
  end;

  streak_now := case
    when w.last_claim = current_date then greatest(1, w.streak)
    when w.last_claim = current_date - 1 then greatest(1, w.streak) + 1
    else 1
  end;

  return jsonb_build_object(
    'balance', w.balance,
    'chatBalance', w.chat_balance,
    'earned', w.earned,
    'plan', w.plan,
    'chat', jsonb_build_object(
      'week', wallet_week_key(),
      'used', w.chat_budget_used,
      'paid', w.chat_paid,
      'balance', w.chat_balance,
      'weekTotal', pv.weekly_chat_y,
      'weekUnlocked', unlocked,
      'weekLeft', week_left,
      -- Сколько Y чата доступно прямо сейчас: бесплатный остаток + купленное.
      'total', week_left + w.chat_balance
    ),
    'claim', jsonb_build_object(
      'ready', y_grant > 0 or chat_grant > 0,
      'daysLeft', case when y_grant > 0 or chat_grant > 0 then 0 else 1 end,
      'nextY', y_grant,
      'dailyY', daily_y,
      'nextChatY', chat_grant,
      'dailyChatY', daily_chat_y,
      'streak', streak_now,
      'streakToday', w.last_claim = current_date,
      'yStalled', greatest(0, pv.cap - w.earned) <= 0,
      'chatStalled', unlocked >= pv.weekly_chat_y,
      'claimedToday', w.last_claim = current_date,
      -- Алиасы на один релиз: старый бандл не должен показывать «+0».
      'nextMessages', chat_grant,
      'dailyMessages', daily_chat_y,
      'msgStalled', unlocked >= pv.weekly_chat_y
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
 * Ежедневный подарок: Y генерации + дневная доля Y чата, один раз в день.
 * Обе части закрываются одной датой last_claim — это один подарок, а не два.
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
  streak_now integer;
begin
  perform wallet_ensure(p_device);
  -- Блокировка строки: два параллельных запроса не заберут награду дважды.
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
    when w.last_claim = current_date then 0
    else least(daily_chat_y, greatest(0, pv.weekly_chat_y - w.chat_budget_unlocked))
  end;

  if y_grant <= 0 and chat_grant <= 0 then
    return jsonb_build_object(
      'ok', false,
      'reason', case
        when w.last_claim = current_date then 'today'
        when greatest(0, pv.cap - w.earned) <= 0 then 'stalled'
        else 'messages_done'
      end,
      'snapshot', wallet_snapshot(p_device)
    );
  end if;

  streak_now := case
    when w.last_claim = current_date - 1 then greatest(1, w.streak) + 1
    when w.last_claim = current_date then greatest(1, w.streak)
    else 1
  end;

  update user_wallets
     set balance = balance + y_grant,
         earned = earned + y_grant,
         chat_budget_unlocked = least(
           pv.weekly_chat_y,
           chat_budget_unlocked + chat_grant
         ),
         streak = streak_now,
         last_claim = current_date,
         last_msg_claim = current_date,
         updated_at = now()
   where device_key = p_device;

  if y_grant > 0 then
    insert into wallet_events (device_key, amount, reason)
    values (p_device, -y_grant, 'ежедневный подарок');
  end if;

  return jsonb_build_object(
    'ok', true,
    'grant', y_grant,
    'grantChatY', chat_grant,
    'streak', streak_now,
    -- Алиас для старого бандла.
    'grantMessages', chat_grant,
    'snapshot', wallet_snapshot(p_device)
  );
end;
$$;

/**
 * Списание реплики чата из отдельных карманов:
 *   1) бесплатный недельный лимит (открыт подарком);
 *   2) старые купленные сообщения (1 единица = 1 реплика любой модели);
 *   3) купленный Y чата.
 * Y генерации не трогаем: балансы независимы. Возврат идёт в те же карманы.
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
  from_budget integer;
  from_paid integer;
  from_chat integer;
  remaining integer;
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

  cost := greatest(1, round(v_price * (1 - pv.discount))::int);

  -- 1. Бесплатный лимит — сколько помещается.
  from_budget := least(cost, week_left);
  remaining := cost - from_budget;

  -- 2. Старый купленный пакет сообщений.
  from_paid := least(w.chat_paid, remaining);
  remaining := remaining - from_paid;

  -- 3. Купленный Y чата.
  from_chat := remaining;
  if from_chat > w.chat_balance then
    return jsonb_build_object(
      'ok', false,
      'need', from_chat - w.chat_balance,
      'snapshot', wallet_snapshot(p_device)
    );
  end if;

  update user_wallets
     set chat_budget_used = chat_budget_used + from_budget,
         chat_paid = chat_paid - from_paid,
         chat_balance = chat_balance - from_chat,
         updated_at = now()
   where device_key = p_device;

  insert into wallet_chat_spends
    (device_key, units, cost_y, from_week, from_paid, from_budget_y, from_chat_balance)
  values
    (p_device, v_price, from_chat, 0, from_paid, from_budget, from_chat)
  returning id into spend_id;

  if from_chat > 0 then
    insert into wallet_events (device_key, amount, reason)
    values (p_device, from_chat, 'чат: из баланса чата');
  end if;

  return jsonb_build_object(
    'ok', true,
    'spendId', spend_id,
    'costY', from_chat,
    'units', v_price,
    'fromBudgetY', from_budget,
    'fromWeek', 0,
    'fromPaid', from_paid,
    'fromChatBalance', from_chat,
    'snapshot', wallet_snapshot(p_device)
  );
end;
$$;

/** Возврат: восстанавливает ровно те карманы, откуда списали. */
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

  if s.from_chat_balance > 0 then
    update user_wallets
       set chat_balance = chat_balance + s.from_chat_balance,
           updated_at = now()
     where device_key = p_device;
    insert into wallet_events (device_key, amount, reason)
    values (p_device, -s.from_chat_balance, 'возврат: чат');
  elsif s.cost_y > 0 then
    -- Старые квитанции до разделения кошельков списывали Y генерации.
    update user_wallets
       set balance = balance + s.cost_y,
           updated_at = now()
     where device_key = p_device;
    insert into wallet_events (device_key, amount, reason)
    values (p_device, -s.cost_y, 'возврат: чат');
  end if;

  update user_wallets
     set chat_budget_used = greatest(0, chat_budget_used - s.from_budget_y),
         chat_paid = chat_paid + s.from_paid,
         updated_at = now()
   where device_key = p_device;

  return jsonb_build_object('ok', true, 'snapshot', wallet_snapshot(p_device));
end;
$$;

/** Сброс (админ): обнуляет оба баланса, стрик и недельные счётчики. */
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
         earned = 0,
         chat_used = 0,
         chat_unlocked = 0,
         chat_budget_used = 0,
         chat_budget_unlocked = 0,
         chat_paid = 0,
         streak = 0,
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
  'Списывает реплику из бесплатного недельного лимита, старого пака и купленного Y чата; Y генерации не трогает.';
