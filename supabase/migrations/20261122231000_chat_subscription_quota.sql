-- Бесплатный бонус Y чата снова одинаковый для всех: 1 Y/день по кнопке.
-- Подписка даёт отдельную ежедневную квоту, которая начисляется автоматически:
-- Yume +2 Y, Pro +6 Y. Итого в день: Free 1, Yume 3, Pro 7.
--
-- Квота начисляется один раз в календарный день при первом обращении к
-- кошельку/чату (wallet_snapshot, wallet_claim, wallet_chat_reserve).
-- Дневного бюджета по-прежнему нет: всё копится в chat_balance_kopecks.

begin;

alter table public.user_wallets
  add column if not exists subscription_chat_day date;

create or replace function public.wallet_accrue_subscription_chat(p_device text)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  w user_wallets%rowtype;
  grant_y integer;
begin
  perform wallet_ensure(p_device);
  select * into w from user_wallets where device_key = p_device for update;

  if w.plan = 'free' or w.subscription_chat_day = current_date then
    return;
  end if;

  grant_y := case w.plan when 'pro' then 6 when 'yume' then 2 else 0 end;
  if grant_y <= 0 then
    return;
  end if;

  update user_wallets
     set chat_balance_kopecks = chat_balance_kopecks + grant_y * 100,
         chat_balance = (chat_balance_kopecks + grant_y * 100) / 100,
         subscription_chat_day = current_date,
         updated_at = now()
   where device_key = p_device;

  insert into wallet_events (device_key, amount, reason)
  values (p_device, -grant_y, 'подписка: +' || grant_y || ' Y чата');
end;
$$;

revoke all on function public.wallet_accrue_subscription_chat(text)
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
begin
  perform wallet_ensure(p_device);
  perform wallet_accrue_subscription_chat(p_device);
  select * into w from user_wallets where device_key = p_device;

  gift_chat := 1;
  subscription_chat_y := case w.plan when 'pro' then 6 when 'yume' then 2 else 0 end;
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
      'nextChatY', gift_chat,
      'dailyChatY', gift_chat,
      'subscriptionChatY', subscription_chat_y,
      'dailyTotalY', gift_chat + subscription_chat_y,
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
 * Ежедневный бесплатный бонус: 1 Y чата + картинка + стрик. Квота подписки
 * начисляется отдельно и автоматически, поэтому кнопка её не выдаёт.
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
  streak_now integer;
begin
  perform wallet_ensure(p_device);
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
    'subscriptionChatY', subscription_chat_y,
    'dailyTotalY', gift_chat + subscription_chat_y,
    'grantImage', 1,
    'streak', streak_now,
    'snapshot', wallet_snapshot(p_device)
  );
end;
$$;

comment on function public.wallet_claim(text) is
  'Ежедневный подарок: 1 картинка + 1 Y чата всем и стрик. Квота подписки начисляется отдельно автоматически.';

/**
 * Резерв под реплику: только запас Y чата, без дневной квоты.
 * Перед резервом начисляем квоту подписки, если сегодня ещё не начисляли.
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

commit;
