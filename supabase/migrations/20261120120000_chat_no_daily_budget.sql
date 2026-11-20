-- Чат больше не имеет суточного бюджета в копейках.
--
-- Было: Free получал 50 копеек себестоимости в день, Yume — 350, Pro — 1000.
-- Остаток не переносился, поэтому интерфейс показывал «осталось 50 из 50 коп.
-- на сегодня», а накопленный запас Y чата тратился только после лимита.
--
-- Стало: единственный источник оплаты реплики — запас Y чата в копейках
-- (chat_balance_kopecks). Подарок +1 Y в день копится в нём без потолка, и
-- пользователь может потратить весь запас в любой момент, в том числе на Free.
--
-- Дневные поля (chat_cost_day / chat_cost_used) остаются в таблице для
-- совместимости со старым бандлом, но новые функции их не расходуют.

begin;

/**
 * Резерв под реплику: только запас Y чата, без дневной квоты.
 * p_max_kopecks — верхняя оценка себестоимости по входу и max_tokens.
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
  charge_id bigint;
begin
  perform wallet_ensure(p_device);
  select * into w from user_wallets where device_key = p_device for update;

  requested := greatest(1, least(coalesce(p_max_kopecks, 1), 100000));

  if w.chat_balance_kopecks < requested then
    return jsonb_build_object(
      'ok', false,
      'need', requested - greatest(0, w.chat_balance_kopecks),
      'snapshot', wallet_snapshot(p_device)
    );
  end if;

  update user_wallets
     set chat_balance_kopecks = chat_balance_kopecks - requested,
         chat_balance = (chat_balance_kopecks - requested) / 100,
         updated_at = now()
   where device_key = p_device;

  insert into wallet_chat_charges
    (device_key, reserved_kopecks, from_budget, from_chat, from_chat_kopecks)
  values
    (p_device, requested, 0, ceil(requested / 100.0)::integer, requested)
  returning id into charge_id;

  return jsonb_build_object(
    'ok', true,
    'chargeId', charge_id,
    'reserved', requested,
    'fromBudget', 0,
    'fromChat', ceil(requested / 100.0)::integer,
    'fromChatKopecks', requested,
    'snapshot', wallet_snapshot(p_device)
  );
end;
$$;

/**
 * После ответа: списываем фактическую себестоимость, разницу возвращаем в
 * запас Y чата. Больше резерва взять неоткуда — дневной квоты нет.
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

  update user_wallets
     set chat_balance_kopecks = chat_balance_kopecks + refund,
         chat_balance = (chat_balance_kopecks + refund) / 100,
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

/** Сбой провайдера: возвращаем весь резерв в запас Y чата. */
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
         updated_at = now()
   where device_key = p_device;

  return jsonb_build_object('ok', true, 'snapshot', wallet_snapshot(p_device));
end;
$$;

/**
 * Снимок: дневного бюджета больше нет. costTotal/costUsed/costLeft отдаём
 * нулями, чтобы старый клиент не рисовал несуществующий лимит; всё доступное
 * на чат — это chat.balanceKopecks / balance / total.
 */
create or replace function public.wallet_snapshot(p_device text)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  w user_wallets%rowtype;
  gift_chat integer;
  streak_now integer;
  chat_y numeric;
begin
  perform wallet_ensure(p_device);
  select * into w from user_wallets where device_key = p_device;

  gift_chat := 1;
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
      -- Всё доступное на чат: только накопленный запас.
      'total', chat_y
    ),
    'claim', jsonb_build_object(
      'ready', w.last_claim is distinct from current_date,
      'daysLeft', case when w.last_claim = current_date then 1 else 0 end,
      'nextY', 0,
      'dailyY', 0,
      'nextChatY', gift_chat,
      'dailyChatY', gift_chat,
      'dailyChatKopecks', 0,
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
 * Ежедневный подарок: 1 Y чата + картинка + стрик.
 * Потолка накопления на Free больше нет: запас копится, пока его не потратят.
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
  gift_kopecks integer;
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

  gift_kopecks := gift_chat * 100;

  streak_now := case
    when w.last_claim = current_date - 1 then greatest(1, w.streak) + 1
    else 1
  end;

  update user_wallets
     set chat_balance_kopecks = chat_balance_kopecks + gift_kopecks,
         chat_balance = (chat_balance_kopecks + gift_kopecks) / 100,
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
  'Ежедневный подарок: 1 картинка + 1 Y чата и стрик. Y чата копится без потолка.';

commit;
