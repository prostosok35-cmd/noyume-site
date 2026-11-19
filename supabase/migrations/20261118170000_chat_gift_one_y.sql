-- Ежедневный подарок Y чата: 1 Y на всех тарифах.
--
-- Раньше было 1 / 2 / 3 Y в день. На Yume два Y съедали почти весь месячный
-- запас подписки, а на Pro три Y были щедрее, чем нужно. Теперь подарок
-- одинаковый, а разницу между тарифами делают дневной бюджет и модели.

begin;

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
 * Ежедневный подарок: 1 Y чата + картинка + стрик. Y генерации не выдаём.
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

  -- Ежедневный подарок Y чата: 1 Y на всех тарифах. Это добавка к дневному
  -- бюджету, а не сам бюджет.
  gift_chat := 1;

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
  'Ежедневный подарок: 1 картинка + 1 Y чата и стрик. Y генерации не выдаёт.';

commit;
