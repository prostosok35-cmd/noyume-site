-- Кошелёк Y чата теперь хранится в копейках: 100 копеек = 1 Y.
-- Раньше это было целое число Y, поэтому в интерфейсе было «0», а не «0.00 Y»,
-- и реплика дешевле 1 Y всё равно списывала целый Y из запаса.
--
-- Дневной бюджет уже считается в копейках, так что теперь оба кошелька
-- говорят на одной шкале. chat_balance остаётся целым зеркалом для старого
-- бандла (полные Y), новые функции читают и пишут chat_balance_kopecks.

begin;

alter table public.user_wallets
  add column if not exists chat_balance_kopecks integer not null default 0;

comment on column public.user_wallets.chat_balance_kopecks is
  'Остаток Y чата в копейках; 100 копеек = 1 Y.';

-- Переносим старые целые Y в копейки. chat_balance не обнуляем: старый
-- бандл должен продолжать видеть полные Y, пока не обновится.
update public.user_wallets
   set chat_balance_kopecks = greatest(0, chat_balance) * 100
 where chat_balance_kopecks = 0
   and chat_balance > 0;

-- Квитанция должна знать, сколько именно копеек взято из запаса.
alter table public.wallet_chat_charges
  add column if not exists from_chat_kopecks integer not null default 0;

update public.wallet_chat_charges
   set from_chat_kopecks = from_chat * 100
 where from_chat_kopecks = 0
   and from_chat > 0
   and not settled
   and not refunded;

/**
 * Создать кошелёк, выдать welcome и сбросить суточные счётчики.
 * Welcome: 10 Y генерации + 20 Y чата (2000 копеек).
 */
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
         chat_balance_kopecks = chat_balance_kopecks + 2000,
         chat_balance = (chat_balance_kopecks + 2000) / 100,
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

  update user_wallets
     set chat_cost_day = current_date,
         chat_cost_used = 0,
         updated_at = now()
   where device_key = p_device
     and chat_cost_day is distinct from current_date;
end;
$$;

/** Снимок: два баланса, дневной бюджет чата, подарок, стрик и история. */
create or replace function public.wallet_snapshot(p_device text)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  w user_wallets%rowtype;
  pv record;
  quota integer;
  day_used integer;
  day_left integer;
  cost_quota integer;
  cost_used integer;
  cost_left integer;
  gift_chat integer;
  streak_now integer;
  chat_y numeric;
begin
  perform wallet_ensure(p_device);
  select * into w from user_wallets where device_key = p_device;
  select * into pv from wallet_plan_values(w.plan);

  quota := pv.daily_chat_y;
  day_used := case when w.chat_budget_day = current_date then w.chat_budget_used else 0 end;
  day_left := greatest(0, quota - day_used);

  cost_quota := wallet_chat_daily_kopecks(w.plan);
  cost_used := case when w.chat_cost_day = current_date then w.chat_cost_used else 0 end;
  cost_left := greatest(0, cost_quota - cost_used);

  gift_chat := case w.plan when 'pro' then 3 when 'yume' then 2 else 1 end;
  chat_y := round(w.chat_balance_kopecks / 100.0, 2);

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
      'dayTotal', quota,
      'dayUsed', day_used,
      'dayLeft', day_left,
      'week', current_date,
      'weekTotal', quota,
      'weekUnlocked', quota,
      'weekLeft', day_left,
      'used', day_used,
      'paid', w.chat_paid,
      'balance', chat_y,
      'balanceKopecks', w.chat_balance_kopecks,
      'costDay', current_date,
      'costTotal', cost_quota,
      'costUsed', cost_used,
      'costLeft', cost_left,
      -- Всё доступное на чат в Y: остаток дня + запас, оба в копейках.
      'total', round((cost_left + w.chat_balance_kopecks) / 100.0, 2)
    ),
    'claim', jsonb_build_object(
      'ready', w.last_claim is distinct from current_date,
      'daysLeft', case when w.last_claim = current_date then 1 else 0 end,
      'nextY', 0,
      'dailyY', 0,
      'nextChatY', gift_chat,
      'dailyChatY', gift_chat,
      'dailyChatKopecks', cost_quota,
      'imageReady', (w.gift_image_day = current_date and not w.gift_image_used),
      'imageUsed', (w.gift_image_day = current_date and w.gift_image_used),
      'streak', streak_now,
      'streakToday', w.last_claim = current_date,
      'yStalled', false,
      'chatStalled', false,
      'claimedToday', w.last_claim = current_date,
      -- Алиасы старого бандла.
      'nextMessages', gift_chat,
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
 * Ежедневный подарок: Y чата + картинка + стрик. Y генерации не выдаём.
 * `cancel` — если подарок уже забран сегодня, кнопка не нужна.
 */
create or replace function public.wallet_claim(p_device text)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  w user_wallets%rowtype;
  gift_chat integer;
  streak_now integer;
begin
  perform wallet_ensure(p_device);
  select * into w from user_wallets where device_key = p_device for update;

  if w.last_claim = current_date then
    return jsonb_build_object(
      'ok', false,
      'reason', 'today',
      'snapshot', wallet_snapshot(p_device)
    );
  end if;

  -- Y чата: 1 / 2 / 3 в день. Это добавка к дневному токенному бюджету,
  -- а не сам бюджет — иначе бесплатный тариф получал бы больше, чем стоит.
  gift_chat := case w.plan when 'pro' then 3 when 'yume' then 2 else 1 end;

  streak_now := case
    when w.last_claim = current_date - 1 then greatest(1, w.streak) + 1
    else 1
  end;

  update user_wallets
     set chat_balance_kopecks = chat_balance_kopecks + gift_chat * 100,
         chat_balance = (chat_balance_kopecks + gift_chat * 100) / 100,
         streak = streak_now,
         last_claim = current_date,
         gift_image_day = current_date,
         gift_image_used = false,
         updated_at = now()
   where device_key = p_device;

  insert into wallet_events (device_key, amount, reason)
  values (p_device, -gift_chat, 'ежедневный подарок: Y чата');

  return jsonb_build_object(
    'ok', true,
    'grant', 0,
    'grantChatY', gift_chat,
    'grantImage', 1,
    'streak', streak_now,
    'snapshot', wallet_snapshot(p_device)
  );
end;
$$;

comment on function public.wallet_claim(text) is
  'Ежедневный подарок: 1 картинка + 1/2/3 Y чата и стрик. Y генерации не выдаёт.';

/**
 * Паки Y чата за Y генерации. Y чата не сгорает и тратится после дневного
 * бюджета; запас хранится в копейках, поэтому списание точное.
 * Расчёт идёт по фиксированной таблице на сервере, клиент присылает только id.
 */
create or replace function public.wallet_buy_chat(p_device text, p_pack text)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  w user_wallets%rowtype;
  grant_chat integer;
  cost integer;
begin
  perform wallet_ensure(p_device);
  select * into w from user_wallets where device_key = p_device for update;

  case p_pack
    when 'chat-50' then grant_chat := 50; cost := 30;
    when 'chat-175' then grant_chat := 175; cost := 100;
    when 'chat-550' then grant_chat := 550; cost := 300;
    else
      return jsonb_build_object(
        'ok', false,
        'error', 'unknown_pack',
        'need', 0,
        'snapshot', wallet_snapshot(p_device)
      );
  end case;

  if w.balance < cost then
    return jsonb_build_object(
      'ok', false,
      'error', 'insufficient_funds',
      'need', cost - w.balance,
      'snapshot', wallet_snapshot(p_device)
    );
  end if;

  update user_wallets
     set balance = balance - cost,
         earned = greatest(0, earned - cost),
         chat_balance_kopecks = chat_balance_kopecks + grant_chat * 100,
         chat_balance = (chat_balance_kopecks + grant_chat * 100) / 100,
         updated_at = now()
   where device_key = p_device;

  insert into wallet_events (device_key, amount, reason)
  values (p_device, cost, 'чат: +' || grant_chat || ' Y чата');

  return jsonb_build_object(
    'ok', true,
    'costY', cost,
    'grantChatY', grant_chat,
    'snapshot', wallet_snapshot(p_device)
  );
end;
$$;

comment on function public.wallet_buy_chat(text, text) is
  'Покупка Y чата за Y генерации: chat-50 / chat-175 / chat-550. Не сгорает.';

/**
 * Резерв до провайдера. p_max_kopecks — верхняя оценка по входу и max_tokens,
 * чтобы параллельные запросы не могли потратить больше дневного бюджета.
 * Недостающее берём из запаса Y чата точными копейками.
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
  quota integer;
  used integer;
  left_kopecks integer;
  requested integer;
  from_budget integer;
  from_chat_kopecks integer;
  covered integer;
  charge_id bigint;
begin
  perform wallet_ensure(p_device);
  select * into w from user_wallets where device_key = p_device for update;

  quota := wallet_chat_daily_kopecks(w.plan);
  used := case when w.chat_cost_day = current_date then w.chat_cost_used else 0 end;
  left_kopecks := greatest(0, quota - used);

  requested := greatest(1, least(coalesce(p_max_kopecks, 1), 100000));
  from_budget := least(requested, left_kopecks);
  from_chat_kopecks := 0;
  covered := from_budget;

  -- Запас Y чата: списываем ровно столько копеек, сколько не влезло в день.
  if covered < requested and w.chat_balance_kopecks > 0 then
    from_chat_kopecks := least(w.chat_balance_kopecks, requested - covered);
    covered := covered + from_chat_kopecks;
  end if;

  if covered < requested then
    return jsonb_build_object(
      'ok', false,
      'need', requested - covered,
      'snapshot', wallet_snapshot(p_device)
    );
  end if;

  update user_wallets
     set chat_cost_day = current_date,
         chat_cost_used = used + from_budget,
         chat_balance_kopecks = chat_balance_kopecks - from_chat_kopecks,
         chat_balance = (chat_balance_kopecks - from_chat_kopecks) / 100,
         updated_at = now()
   where device_key = p_device;

  insert into wallet_chat_charges
    (device_key, reserved_kopecks, from_budget, from_chat, from_chat_kopecks)
  values
    (p_device, covered, from_budget, 0, from_chat_kopecks)
  returning id into charge_id;

  return jsonb_build_object(
    'ok', true,
    'chargeId', charge_id,
    'reserved', covered,
    'fromBudget', from_budget,
    -- Для разрезов в логах: сколько это в целых Y (только метка).
    'fromChat', case
      when from_chat_kopecks > 0 then ceil(from_chat_kopecks / 100.0)::integer
      else 0
    end,
    'fromChatKopecks', from_chat_kopecks,
    'snapshot', wallet_snapshot(p_device)
  );
end;
$$;

/**
 * Расчёт после ответа. Возвращает разницу резерва в тот же бюджет, а если
 * фактическая сумма оказалась больше резерва — добирает из остатка дня.
 * Неиспользованный запас Y чата возвращается копейка в копейку.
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
  w user_wallets%rowtype;
  quota integer;
  used integer;
  left_kopecks integer;
  actual integer;
  extra integer;
  extra_paid integer;
  budget_used_actual integer;
  budget_refund integer;
  chat_reserved integer;
  chat_used_actual integer;
  chat_refund integer;
begin
  perform wallet_ensure(p_device);
  select * into c from wallet_chat_charges
   where id = p_charge_id and device_key = p_device
   for update;
  if not found then
    return jsonb_build_object('ok', false, 'snapshot', wallet_snapshot(p_device));
  end if;
  if c.refunded then
    return jsonb_build_object('ok', true, 'snapshot', wallet_snapshot(p_device));
  end if;
  if c.settled then
    return jsonb_build_object('ok', true, 'snapshot', wallet_snapshot(p_device));
  end if;

  select * into w from user_wallets where device_key = p_device for update;
  quota := wallet_chat_daily_kopecks(w.plan);
  used := case when w.chat_cost_day = current_date then w.chat_cost_used else 0 end;
  left_kopecks := greatest(0, quota - used);

  actual := greatest(0, coalesce(p_actual_kopecks, 0));
  extra := greatest(0, actual - c.reserved_kopecks);
  extra_paid := least(extra, left_kopecks);
  actual := least(actual, c.reserved_kopecks + extra_paid);

  budget_used_actual := least(actual, c.from_budget);
  budget_refund := greatest(0, c.from_budget - budget_used_actual);

  chat_reserved := case
    when c.from_chat_kopecks > 0 then c.from_chat_kopecks
    else c.from_chat * 100
  end;
  chat_used_actual := least(chat_reserved, greatest(0, actual - budget_used_actual));
  chat_refund := greatest(0, chat_reserved - chat_used_actual);

  update user_wallets
     set chat_cost_day = current_date,
         chat_cost_used = greatest(0, used - budget_refund + extra_paid),
         chat_balance_kopecks = chat_balance_kopecks + chat_refund,
         chat_balance = (chat_balance_kopecks + chat_refund) / 100,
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

/** Сбой провайдера: возвращаем весь резерв и запас Y чата. */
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
  same_day boolean;
  chat_reserved integer;
begin
  perform wallet_ensure(p_device);
  select * into c from wallet_chat_charges
   where id = p_charge_id and device_key = p_device
   for update;
  -- Возврат только до расчёта: после settle деньги уже списаны по факту.
  if not found or c.refunded or c.settled then
    return jsonb_build_object('ok', false, 'snapshot', wallet_snapshot(p_device));
  end if;

  select chat_cost_day = current_date into same_day
    from user_wallets where device_key = p_device;

  chat_reserved := case
    when c.from_chat_kopecks > 0 then c.from_chat_kopecks
    else c.from_chat * 100
  end;

  update wallet_chat_charges
     set refunded = true,
         settled = true
   where id = c.id;

  update user_wallets
     set chat_cost_used = case
           when same_day then greatest(0, chat_cost_used - c.from_budget)
           else chat_cost_used
         end,
         chat_balance_kopecks = chat_balance_kopecks + chat_reserved,
         chat_balance = (chat_balance_kopecks + chat_reserved) / 100,
         updated_at = now()
   where device_key = p_device;

  return jsonb_build_object('ok', true, 'snapshot', wallet_snapshot(p_device));
end;
$$;

/** Сброс (админ): обнуляет балансы, стрик, квоту, бюджет и подарок. */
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
