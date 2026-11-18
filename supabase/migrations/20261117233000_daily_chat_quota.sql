-- Суточная квота чата вместо недельного лимита + паки только на генерацию.
--
-- Было: `weeklyChatY` открывался ежедневным подарком и копился на неделю.
-- 84 Y у Yume можно было сжечь за вечер, а к понедельнику остаток сгорал.
-- Стало: каждый день автоматически доступно 5 / 7 / 15 Y (Free / Yume / Pro).
-- Сегодняшний остаток не переносится на завтра — как дневной лимит у
-- Character.AI. Y генерации и Y чата остаются разными кошельками; купленного
-- Y чата больше нет, но старый chat_balance продолжает тратиться.
--
-- Скидки тарифов убраны: цена пака одна для всех, а ценность подписки — модели
-- и суточная квота чата, а не скидочная арифметика.

begin;

alter table public.user_wallets
  add column if not exists chat_budget_day date;

comment on column public.user_wallets.chat_budget_day is
  'День, за который израсходована суточная квота чата. При смене дня квота обнуляется.';

-- Сигнатуру с OUT-параметрами нельзя расширить через create or replace.
drop function if exists public.wallet_plan_values(text);
create function public.wallet_plan_values(
  p_plan text,
  out weekly_y integer,
  out weekly_msgs integer,
  out weekly_chat_y integer,
  out daily_chat_y integer,
  out cap integer,
  out discount numeric
)
language sql
immutable
as $$
  select
    case p_plan when 'pro' then 21 when 'yume' then 14 else 7 end,
    case p_plan when 'pro' then 105 when 'yume' then 49 else 35 end,
    case p_plan when 'pro' then 105 when 'yume' then 49 else 35 end,
    case p_plan when 'pro' then 15 when 'yume' then 7 else 5 end,
    case p_plan when 'pro' then 40 when 'yume' then 25 else 15 end,
    0::numeric;
$$;

comment on function public.wallet_plan_values(text) is
  'Лимиты тарифа: Y генерации, Y чата в неделю, суточная квота чата, потолок. Скидок нет.';

revoke all on function public.wallet_plan_values(text) from public, anon, authenticated;
grant execute on function public.wallet_plan_values(text) to service_role;

-- При каждом снимке/списании, если наступил новый день, квота полная.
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

  update user_wallets w
     set chat_budget_day = current_date,
         chat_budget_used = 0,
         chat_budget_unlocked = (select daily_chat_y from wallet_plan_values(w.plan)),
         chat_used = 0,
         chat_unlocked = 0,
         updated_at = now()
   where device_key = p_device
     and chat_budget_day is distinct from current_date;
end;
$$;

/** Снимок: два баланса, суточная квота чата, подарок, стрик и история. */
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
  quota integer;
  day_used integer;
  day_left integer;
  daily_y integer;
  y_grant integer;
  streak_now integer;
begin
  perform wallet_ensure(p_device);
  select * into w from user_wallets where device_key = p_device;
  select * into pv from wallet_plan_values(w.plan);

  d := extract(isodow from current_date)::int - 1; -- 0 = понедельник
  quota := pv.daily_chat_y;
  day_used := case when w.chat_budget_day = current_date then w.chat_budget_used else 0 end;
  day_left := greatest(0, quota - day_used);

  -- Дневная доля weekly_y: cumulative(round), как в клиенте.
  daily_y := round(pv.weekly_y * (d + 1) / 7.0)::int
           - case when d > 0 then round(pv.weekly_y * d / 7.0)::int else 0 end;

  y_grant := case
    when w.last_claim = current_date then 0
    else least(daily_y, greatest(0, pv.cap - w.earned))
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
      'day', current_date,
      'dayTotal', quota,
      'dayUsed', day_used,
      'dayLeft', day_left,
      'used', day_used,
      'paid', w.chat_paid,
      'balance', w.chat_balance,
      -- Алиасы старого бандла: теперь это суточные значения.
      'week', current_date,
      'weekTotal', quota,
      'weekUnlocked', quota,
      'weekLeft', day_left,
      'total', day_left + w.chat_balance
    ),
    'claim', jsonb_build_object(
      'ready', y_grant > 0,
      'daysLeft', case when y_grant > 0 then 0 else 1 end,
      'nextY', y_grant,
      'dailyY', daily_y,
      'nextChatY', 0,
      'dailyChatY', quota,
      'streak', streak_now,
      'streakToday', w.last_claim = current_date,
      'yStalled', greatest(0, pv.cap - w.earned) <= 0,
      'chatStalled', false,
      'claimedToday', w.last_claim = current_date,
      -- Алиасы на один релиз.
      'nextMessages', 0,
      'dailyMessages', 0,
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
 * Ежедневный подарок: только Y генерации + стрик. Квота чата обновляется
 * сама в wallet_ensure и кнопки не требует.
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
  y_grant integer;
  streak_now integer;
begin
  perform wallet_ensure(p_device);
  select * into w from user_wallets where device_key = p_device for update;
  select * into pv from wallet_plan_values(w.plan);
  d := extract(isodow from current_date)::int - 1;

  daily_y := round(pv.weekly_y * (d + 1) / 7.0)::int
           - case when d > 0 then round(pv.weekly_y * d / 7.0)::int else 0 end;

  y_grant := case
    when w.last_claim = current_date then 0
    else least(daily_y, greatest(0, pv.cap - w.earned))
  end;

  if y_grant <= 0 then
    return jsonb_build_object(
      'ok', false,
      'reason', case
        when w.last_claim = current_date then 'today'
        else 'stalled'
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
         streak = streak_now,
         last_claim = current_date,
         updated_at = now()
   where device_key = p_device;

  insert into wallet_events (device_key, amount, reason)
  values (p_device, -y_grant, 'ежедневный подарок');

  return jsonb_build_object(
    'ok', true,
    'grant', y_grant,
    'grantChatY', 0,
    'streak', streak_now,
    'grantMessages', 0,
    'snapshot', wallet_snapshot(p_device)
  );
end;
$$;

/**
 * Списание реплики: сначала сегодняшняя бесплатная квота, потом старые
 * купленные сообщения и chat_balance. Y генерации не трогаем.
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
  quota integer;
  day_used integer;
  day_left integer;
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

  quota := pv.daily_chat_y;
  day_used := case when w.chat_budget_day = current_date then w.chat_budget_used else 0 end;
  day_left := greatest(0, quota - day_used);

  cost := greatest(1, v_price);

  from_budget := least(cost, day_left);
  remaining := cost - from_budget;

  from_paid := least(w.chat_paid, remaining);
  remaining := remaining - from_paid;

  from_chat := remaining;
  if from_chat > w.chat_balance then
    return jsonb_build_object(
      'ok', false,
      'need', from_chat - w.chat_balance,
      'snapshot', wallet_snapshot(p_device)
    );
  end if;

  update user_wallets
     set chat_budget_day = current_date,
         chat_budget_used = day_used + from_budget,
         chat_budget_unlocked = quota,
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

/** Возврат: квота восстанавливается только в тот же день, chat_balance — всегда. */
create or replace function public.wallet_refund_chat(p_device text, p_spend_id bigint)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  s wallet_chat_spends%rowtype;
  same_day boolean;
begin
  perform wallet_ensure(p_device);
  select * into s from wallet_chat_spends
   where id = p_spend_id and device_key = p_device
   for update;
  if not found or s.refunded then
    return jsonb_build_object('ok', false, 'snapshot', wallet_snapshot(p_device));
  end if;
  update wallet_chat_spends set refunded = true where id = s.id;

  select chat_budget_day = current_date into same_day
    from user_wallets where device_key = p_device;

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

  if same_day and s.from_budget_y > 0 then
    update user_wallets
       set chat_budget_used = greatest(0, chat_budget_used - s.from_budget_y),
           updated_at = now()
     where device_key = p_device;
  end if;

  update user_wallets
     set chat_paid = chat_paid + s.from_paid,
         updated_at = now()
   where device_key = p_device;

  return jsonb_build_object('ok', true, 'snapshot', wallet_snapshot(p_device));
end;
$$;

/** Смена тарифа: сразу выдаёт новую суточную квоту чата. */
create or replace function public.wallet_set_plan(p_device text, p_plan text)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
begin
  if p_plan not in ('free', 'yume', 'pro') then
    return jsonb_build_object('ok', false, 'error', 'bad_plan', 'snapshot', wallet_snapshot(p_device));
  end if;
  perform wallet_ensure(p_device);
  update user_wallets
     set plan = p_plan,
         chat_budget_day = current_date,
         chat_budget_used = 0,
         chat_budget_unlocked = (select daily_chat_y from wallet_plan_values(p_plan)),
         updated_at = now()
   where device_key = p_device;
  return jsonb_build_object('ok', true, 'snapshot', wallet_snapshot(p_device));
end;
$$;

/** Сброс (админ): обнуляет оба баланса, стрик и суточную квоту. */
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
         chat_budget_day = null,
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

-- Ценники чата, которые не покрывали себестоимость на дорогом контексте.
-- Y чата больше не продаётся пакетами, но `price_y` остаётся ценой реплики
-- сверх суточной квоты и должен покрывать провайдера.
update public.ai_models set price_y = 2
 where kind = 'chat' and provider = 'ofox' and api_id = 'openai/gpt-6.1-terra';
update public.ai_models set price_y = 3
 where kind = 'chat' and provider = 'ofox' and api_id in ('x-ai/grok-4.6', 'x-ai/grok-4.7');
update public.ai_models set price_y = 4
 where kind = 'chat' and provider = 'ofox'
   and api_id in ('google/gemini-3.8-flash', 'qwen/qwen3.8-max');
update public.ai_models set price_y = 5
 where kind = 'chat' and provider = 'ofox'
   and api_id in ('openai/gpt-6.1-sol', 'anthropic/claude-sonnet-5.5');
update public.ai_models set price_y = 8
 where kind = 'chat' and provider = 'vibecode'
   and api_id in ('claude-fable-5', 'claude-fable-5-1', 'claude-fable-5-2');

revoke all on function public.wallet_snapshot(text) from public, anon, authenticated;
revoke all on function public.wallet_claim(text) from public, anon, authenticated;
revoke all on function public.wallet_spend_chat(text, text) from public, anon, authenticated;
revoke all on function public.wallet_refund_chat(text, bigint) from public, anon, authenticated;
revoke all on function public.wallet_set_plan(text, text) from public, anon, authenticated;
revoke all on function public.wallet_reset(text) from public, anon, authenticated;
grant execute on function public.wallet_snapshot(text) to service_role;
grant execute on function public.wallet_claim(text) to service_role;
grant execute on function public.wallet_spend_chat(text, text) to service_role;
grant execute on function public.wallet_refund_chat(text, bigint) to service_role;
grant execute on function public.wallet_set_plan(text, text) to service_role;
grant execute on function public.wallet_reset(text) to service_role;

commit;
