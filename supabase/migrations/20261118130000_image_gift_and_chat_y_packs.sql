-- Ежедневный подарок: бесплатная картинка + Y чата; паки Y чата.
--
-- Раньше `wallet_claim` выдавал Y генерации. Теперь щедрость ушла в две
-- вещи, которые видно каждый день:
--   • 1 бесплатная картинка на любой модели в стандартном разрешении (1K);
--   • 1/2/3 Y чата в день (Free/Yume/Pro) — они падают в chat_balance и
--     тратятся после дневного токенного бюджета.
-- Y генерации в подарке больше нет: его покупают паками, а не зарабатывают
-- заходом. Картинку отмечает ai-proxy (`wallet_take_free_image`) до вызова
-- провайдера, поэтому повторный запрос в тот же день списывает Y как обычно.
--
-- Y чата снова можно докупить, но не за рубли, а за Y генерации: оплата на
-- сайте ещё не подключена, а так пак становится осмысленным уже сейчас.
-- Купленный Y чата не сгорает и не входит в потолок заработанных Y.

begin;

alter table public.user_wallets
  add column if not exists gift_image_day date,
  add column if not exists gift_image_used boolean not null default false;

comment on column public.user_wallets.gift_image_day is
  'День, на который забрана бесплатная картинка. Новая дата = картинка снова доступна.';
comment on column public.user_wallets.gift_image_used is
  'Бесплатная картинка этого дня уже потрачена.';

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
     set chat_balance = chat_balance + gift_chat,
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
      'week', current_date,
      'weekTotal', quota,
      'weekUnlocked', quota,
      'weekLeft', day_left,
      'used', day_used,
      'paid', w.chat_paid,
      'balance', w.chat_balance,
      'costDay', current_date,
      'costTotal', cost_quota,
      'costUsed', cost_used,
      'costLeft', cost_left,
      'total', round(cost_left / 200.0, 1) + w.chat_balance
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
 * Забрать бесплатную картинку дня. true — картинка была доступна и теперь
 * помечена использованной; false — сегодня уже забрана/потрачена.
 * Вызывается только ai-proxy сервисным ключом.
 */
create or replace function public.wallet_take_free_image(p_device text)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  w user_wallets%rowtype;
begin
  perform wallet_ensure(p_device);
  select * into w from user_wallets where device_key = p_device for update;

  if w.gift_image_day = current_date and not w.gift_image_used then
    update user_wallets
       set gift_image_used = true,
           updated_at = now()
     where device_key = p_device;
    return jsonb_build_object(
      'ok', true,
      'snapshot', wallet_snapshot(p_device)
    );
  end if;

  return jsonb_build_object(
    'ok', false,
    'snapshot', wallet_snapshot(p_device)
  );
end;
$$;

comment on function public.wallet_take_free_image(text) is
  'Отмечает бесплатную картинку дня использованной. Повторно не выдаётся.';

/** Вернуть картинку, если провайдер упал: подарок не должен сгорать. */
create or replace function public.wallet_return_free_image(p_device text)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
begin
  perform wallet_ensure(p_device);
  update user_wallets
     set gift_image_used = false,
         updated_at = now()
   where device_key = p_device
     and gift_image_day = current_date;
  return jsonb_build_object(
    'ok', true,
    'snapshot', wallet_snapshot(p_device)
  );
end;
$$;

/**
 * Паки Y чата за Y генерации. Y чата не сгорает и тратится после дневного
 * бюджета; 1 Y покрывает до 200 копеек себестоимости одной реплики.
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
         chat_balance = chat_balance + grant_chat,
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

revoke all on function public.wallet_claim(text) from public, anon, authenticated;
revoke all on function public.wallet_snapshot(text) from public, anon, authenticated;
revoke all on function public.wallet_take_free_image(text) from public, anon, authenticated;
revoke all on function public.wallet_return_free_image(text) from public, anon, authenticated;
revoke all on function public.wallet_buy_chat(text, text) from public, anon, authenticated;
revoke all on function public.wallet_reset(text) from public, anon, authenticated;

grant execute on function public.wallet_claim(text) to service_role;
grant execute on function public.wallet_snapshot(text) to service_role;
grant execute on function public.wallet_take_free_image(text) to service_role;
grant execute on function public.wallet_return_free_image(text) to service_role;
grant execute on function public.wallet_buy_chat(text, text) to service_role;
grant execute on function public.wallet_reset(text) to service_role;

commit;
