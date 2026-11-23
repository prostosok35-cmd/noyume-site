-- Ежедневный подарок Y чата снова зависит от тарифа:
-- Free — 1 Y, Yume — 2 Y, Pro — 3 Y. Раньше подарок был 1 Y на всех
-- тарифах, поэтому подписка не давала больше чата, чем Free.
--
-- Дневного бюджета по-прежнему нет: подарок копится в chat_balance_kopecks
-- без потолка, а тратится по фактической себестоимости реплики.

begin;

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
 * Ежедневный подарок: 1 картинка + Y чата по тарифу + стрик.
 * Потолка накопления нет: запас копится, пока его не потратят.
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
  gift_kopecks integer;
  streak_now integer;
begin
  perform wallet_ensure(p_device);
  select * into w from user_wallets where device_key = p_device for update;

  gift_chat := case w.plan when 'pro' then 3 when 'yume' then 2 else 1 end;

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
  'Ежедневный подарок: 1 картинка + 1/2/3 Y чата по тарифу и стрик. Y чата копится без потолка.';

commit;
