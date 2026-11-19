-- Потолок накопления Y чата на Free: подарок пополняет запас только до 7 Y.
--
-- Зачем: ежедневный подарок копился бесконечно, поэтому бесплатный аккаунт
-- мог неделями складировать Y чата, не тратя его. На платных тарифах подарок
-- остаётся без потолка. Купленный Y чата и уже накопленный запас не сгорают:
-- ограничение действует только на начисление подарка.
--
-- Подарок по-прежнему даёт картинку и стрик. Если места до 7 Y меньше чем
-- на целый Y, Y не начисляется, но подарок считается забранным.

begin;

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
  free_chat_cap_kopecks constant integer := 700; -- 7 Y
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

  -- Free: запас Y чата растёт подарком только до 7 Y. Купленный Y и всё,
  -- что уже лежит выше потолка, не сгорает.
  if w.plan = 'free' and w.chat_balance_kopecks + gift_kopecks > free_chat_cap_kopecks then
    gift_kopecks := 0;
  end if;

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

  if gift_kopecks > 0 then
    insert into wallet_events (device_key, amount, reason)
    values (p_device, -gift_chat, 'ежедневный подарок: Y чата');
  end if;

  return jsonb_build_object(
    'ok', true,
    'grant', 0,
    'grantChatY', gift_kopecks / 100,
    'grantImage', 1,
    'streak', streak_now,
    'snapshot', wallet_snapshot(p_device)
  );
end;
$$;

comment on function public.wallet_claim(text) is
  'Ежедневный подарок: картинка + Y чата и стрик. На Free Y чата копится только до 7 Y.';

commit;
