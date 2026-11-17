-- Ежедневный забор: Y + дневная доля сообщений.
--
-- До этой миграции недельная квота сообщений открывалась автоматически по
-- дням. Теперь доля дня начисляется только по кнопке «Забрать» — один раз
-- в календарный день (UTC). Пропущенный день не переносится: суммарный
-- недельный лимит не растёт, просто его нельзя получить без визита.
--
-- Y и сообщения можно забрать отдельно: если потолок заработанных Y уже
-- достигнут, сообщения всё равно начисляются. Для этого даты забора
-- хранятся раздельно — last_claim (Y) и last_msg_claim (сообщения).

alter table public.user_wallets
  add column if not exists chat_unlocked integer not null default 0
    check (chat_unlocked >= 0),
  add column if not exists last_msg_claim date;

-- Мягкая миграция текущей недели: сохраняем уже открытые прошлые дни, чтобы
-- не отнять доступ к сообщениям, которые человек уже видел. Сегодняшнюю
-- долю он получит по кнопке.
update public.user_wallets w
set chat_unlocked = sub.unlocked
from (
  select
    w2.device_key,
    least(
      pv.weekly_msgs,
      round(
        pv.weekly_msgs
        * greatest(0, extract(isodow from current_date)::int - 1)
        / 7.0
      )::int
    ) as unlocked
  from public.user_wallets w2
  cross join lateral public.wallet_plan_values(w2.plan) pv
) sub
where w.device_key = sub.device_key
  and w.chat_unlocked = 0;

/**
 * Создать кошелёк, выдать welcome и сбросить неделю.
 * Welcome — разово и не входит в потолок заработанных: это подарок за первый
 * заход, а не пакет недели.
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
         last_msg_claim = null,
         updated_at = now()
   where device_key = p_device
     and chat_week is distinct from wallet_week_key();
end;
$$;

/** Снимок кошелька для клиента: баланс, тариф, квота, награда, история. */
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
  daily_y integer;
  daily_msgs integer;
  y_grant integer;
  msg_grant integer;
begin
  perform wallet_ensure(p_device);
  select * into w from user_wallets where device_key = p_device;
  select * into pv from wallet_plan_values(w.plan);

  d := extract(isodow from current_date)::int - 1; -- 0 = понедельник
  unlocked := least(pv.weekly_msgs, w.chat_unlocked);

  -- Дневные доли weekly_y / weekly_msgs: cumulative(round), как в клиенте.
  daily_y := round(pv.weekly_y * (d + 1) / 7.0)::int
           - case when d > 0 then round(pv.weekly_y * d / 7.0)::int else 0 end;
  daily_msgs := round(pv.weekly_msgs * (d + 1) / 7.0)::int
              - case when d > 0 then round(pv.weekly_msgs * d / 7.0)::int else 0 end;

  y_grant := case
    when w.last_claim = current_date then 0
    else least(daily_y, greatest(0, pv.cap - w.earned))
  end;
  msg_grant := case
    when w.last_msg_claim = current_date then 0
    else least(daily_msgs, greatest(0, pv.weekly_msgs - w.chat_unlocked))
  end;

  return jsonb_build_object(
    'balance', w.balance,
    'earned', w.earned,
    'plan', w.plan,
    'chat', jsonb_build_object(
      'week', wallet_week_key(),
      'used', w.chat_used,
      'paid', w.chat_paid,
      'weekTotal', pv.weekly_msgs,
      'weekUnlocked', unlocked,
      'weekLeft', greatest(0, unlocked - w.chat_used),
      'total', unlocked + w.chat_paid
    ),
    'claim', jsonb_build_object(
      'ready', y_grant > 0 or msg_grant > 0,
      'daysLeft', case when y_grant > 0 or msg_grant > 0 then 0 else 1 end,
      'nextY', y_grant,
      'dailyY', daily_y,
      'nextMessages', msg_grant,
      'dailyMessages', daily_msgs,
      'yStalled', w.last_claim is distinct from current_date and y_grant <= 0,
      'msgStalled', w.last_msg_claim is distinct from current_date and msg_grant <= 0,
      'claimedToday', w.last_claim = current_date and w.last_msg_claim = current_date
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
 * Дневная награда: Y и дневная доля сообщений. Каждый карман закрывается
 * своей датой, поэтому потолок Y не мешает забрать сообщения.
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
  daily_msgs integer;
  y_grant integer;
  msg_grant integer;
begin
  perform wallet_ensure(p_device);
  -- Блокировка строки: два параллельных запроса не заберут награду дважды.
  select * into w from user_wallets where device_key = p_device for update;

  select * into pv from wallet_plan_values(w.plan);
  d := extract(isodow from current_date)::int - 1;

  daily_y := round(pv.weekly_y * (d + 1) / 7.0)::int
           - case when d > 0 then round(pv.weekly_y * d / 7.0)::int else 0 end;
  daily_msgs := round(pv.weekly_msgs * (d + 1) / 7.0)::int
              - case when d > 0 then round(pv.weekly_msgs * d / 7.0)::int else 0 end;

  y_grant := case
    when w.last_claim = current_date then 0
    else least(daily_y, greatest(0, pv.cap - w.earned))
  end;
  msg_grant := case
    when w.last_msg_claim = current_date then 0
    else least(daily_msgs, greatest(0, pv.weekly_msgs - w.chat_unlocked))
  end;

  if y_grant <= 0 and msg_grant <= 0 then
    return jsonb_build_object(
      'ok', false,
      'reason', case
        when w.last_claim = current_date and w.last_msg_claim = current_date then 'today'
        when w.last_claim is distinct from current_date then 'stalled'
        else 'messages_done'
      end,
      'snapshot', wallet_snapshot(p_device)
    );
  end if;

  update user_wallets
     set balance = balance + y_grant,
         earned = earned + y_grant,
         chat_unlocked = least(pv.weekly_msgs, chat_unlocked + msg_grant),
         last_claim = case when y_grant > 0 then current_date else last_claim end,
         last_msg_claim = case when msg_grant > 0 then current_date else last_msg_claim end,
         updated_at = now()
   where device_key = p_device;

  if y_grant > 0 then
    insert into wallet_events (device_key, amount, reason)
    values (p_device, -y_grant, 'дневная награда');
  end if;

  return jsonb_build_object(
    'ok', true,
    'grant', y_grant,
    'grantMessages', msg_grant,
    'snapshot', wallet_snapshot(p_device)
  );
end;
$$;

/**
 * Списание сообщения чата. Цену и число единиц сервер берёт из ai_models,
 * а не из клиента: иначе флагман можно было бы отправить как дешёвую модель.
 *
 * Недельный карман теперь берётся из chat_unlocked: без ежедневного забора
 * сообщения из плана недоступны, купленные (chat_paid) — доступны всегда.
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
  v_units integer;
  unlocked integer;
  week_left integer;
  from_week integer;
  from_paid integer;
  cost integer;
  spend_id bigint;
begin
  perform wallet_ensure(p_device);
  select * into w from user_wallets where device_key = p_device for update;
  select * into pv from wallet_plan_values(w.plan);

  select coalesce(price_y, 1),
         coalesce(quota_units, least(5, greatest(1, round(coalesce(price_y, 1))::int)))
    into v_price, v_units
    from ai_models
   where kind = 'chat' and api_id = p_api_id and active
   limit 1;
  v_price := coalesce(v_price, 1);
  v_units := coalesce(v_units, 1);

  unlocked := least(pv.weekly_msgs, w.chat_unlocked);
  week_left := greatest(0, unlocked - w.chat_used);

  if week_left + w.chat_paid >= v_units then
    from_week := least(v_units, week_left);
    from_paid := v_units - from_week;
    update user_wallets
       set chat_used = chat_used + from_week,
           chat_paid = chat_paid - from_paid,
           updated_at = now()
     where device_key = p_device;
    insert into wallet_chat_spends (device_key, units, cost_y, from_week, from_paid)
    values (p_device, v_units, 0, from_week, from_paid)
    returning id into spend_id;
    return jsonb_build_object(
      'ok', true, 'spendId', spend_id, 'costY', 0, 'units', v_units,
      'fromWeek', from_week, 'fromPaid', from_paid,
      'snapshot', wallet_snapshot(p_device)
    );
  end if;

  cost := greatest(1, round(v_price * (1 - pv.discount))::int);
  if w.balance < cost then
    return jsonb_build_object('ok', false, 'need', cost - w.balance, 'snapshot', wallet_snapshot(p_device));
  end if;
  update user_wallets
     set balance = balance - cost,
         earned = greatest(0, earned - cost),
         updated_at = now()
   where device_key = p_device;
  insert into wallet_chat_spends (device_key, units, cost_y, from_week, from_paid)
  values (p_device, v_units, cost, 0, 0)
  returning id into spend_id;
  insert into wallet_events (device_key, amount, reason)
  values (p_device, cost, 'чат: сверх квоты');
  return jsonb_build_object(
    'ok', true, 'spendId', spend_id, 'costY', cost, 'units', 0,
    'fromWeek', 0, 'fromPaid', 0,
    'snapshot', wallet_snapshot(p_device)
  );
end;
$$;

/** Сброс (админ): обнуляет баланс и квоты устройства. */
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
         earned = 0,
         chat_used = 0,
         chat_paid = 0,
         chat_unlocked = 0,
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
