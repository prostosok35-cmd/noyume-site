-- Серверный кошелёк Y и квота сообщений.
--
-- Зачем: баланс и квота лежали в localStorage, поэтому любой мог открыть
-- DevTools и выдать себе сколько угодно Y (или 999 сообщений). Теперь
-- источник правды — эти таблицы, а клиент только показывает кэш последнего
-- снимка. Все изменения идут через SECURITY DEFINER RPC, которые вызывает
-- только edge-function wallet-api под service_role; anon их выполнять не может.
--
-- Паспорт — device_key (как в ai_usage/user_chats): пока нет входа, это
-- единственный идентификатор. Запросы с чужим ключом не читают чужой кошелёк.

create table if not exists user_wallets (
  device_key text primary key,
  balance integer not null default 0 check (balance >= 0),
  earned integer not null default 0 check (earned >= 0),
  plan text not null default 'free' check (plan in ('free', 'yume', 'pro')),
  chat_week text not null default '',
  chat_used integer not null default 0 check (chat_used >= 0),
  chat_paid integer not null default 0 check (chat_paid >= 0),
  last_claim date,
  welcome_given boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists wallet_events (
  id bigserial primary key,
  device_key text not null,
  -- Положительное — списание, отрицательное — начисление (как в UI-истории).
  amount integer not null,
  reason text not null default '',
  -- Возврат можно сделать только один раз и только по своей трате:
  -- refunded помечает исходную строку, refund_of ссылается на неё у возврата.
  refunded boolean not null default false,
  refund_of bigint references wallet_events(id),
  at timestamptz not null default now()
);

create index if not exists idx_wallet_events_device_at
  on wallet_events (device_key, at desc);

-- Каждая трата сообщения чата — отдельная квитанция. Клиент присылает только
-- её id при возврате; сколько вернуть, сервер помнит сам. Без этого возврат
-- был бы способом начислить себе Y или сообщения из воздуха.
create table if not exists wallet_chat_spends (
  id bigserial primary key,
  device_key text not null,
  units integer not null default 0,
  cost_y integer not null default 0,
  from_week integer not null default 0,
  from_paid integer not null default 0,
  refunded boolean not null default false,
  at timestamptz not null default now()
);

create index if not exists idx_wallet_chat_spends_device_at
  on wallet_chat_spends (device_key, at desc);

-- Идемпотентность: колонки возврата могли появиться в предыдущей версии
-- миграции. create table if not exists их не добавит.
alter table wallet_events add column if not exists refunded boolean not null default false;
alter table wallet_events add column if not exists refund_of bigint;

alter table user_wallets enable row level security;
alter table wallet_events enable row level security;
alter table wallet_chat_spends enable row level security;
-- Политик нет: anon/authenticated не читают и не пишут. Только service_role
-- (edge-function) и SECURITY DEFINER-функции ниже.

drop trigger if exists trg_user_wallets_updated_at on user_wallets;
create trigger trg_user_wallets_updated_at
  before update on user_wallets
  for each row execute function update_updated_at_column();

/** Понедельник текущей недели (ISO) — ключ недельной квоты. */
create or replace function wallet_week_key()
returns text
language sql
stable
as $$
  select (date_trunc('week', now())::date)::text;
$$;

/**
 * Лимиты тарифа. Дублирует PLANS из src/constants/economy.ts: сервер не может
 * доверять клиентским числам, иначе тариф снова обходится из консоли.
 * При смене тарифов править оба места.
 */
create or replace function wallet_plan_values(
  p_plan text,
  out weekly_y integer,
  out weekly_msgs integer,
  out cap integer,
  out discount numeric
)
language sql
immutable
as $$
  select
    case p_plan when 'pro' then 20 when 'yume' then 10 else 10 end,
    case p_plan when 'pro' then 60 when 'yume' then 40 else 30 end,
    case p_plan when 'pro' then 40 when 'yume' then 25 else 15 end,
    case p_plan when 'pro' then 0.15 when 'yume' then 0.10 else 0 end;
$$;

/**
 * Создать кошелёк, выдать welcome и сбросить неделю.
 * Welcome — разово и не входит в потолок заработанных: это подарок за первый
 * заход, а не пакет недели.
 */
create or replace function wallet_ensure(p_device text)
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
         updated_at = now()
   where device_key = p_device
     and chat_week is distinct from wallet_week_key();
end;
$$;

/** Снимок кошелька для клиента: баланс, тариф, квота, награда, история. */
create or replace function wallet_snapshot(p_device text)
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
  left_units integer;
  daily integer;
  reward integer;
begin
  perform wallet_ensure(p_device);
  select * into w from user_wallets where device_key = p_device;
  select * into pv from wallet_plan_values(w.plan);

  d := extract(isodow from current_date)::int - 1; -- 0 = понедельник
  unlocked := least(pv.weekly_msgs, round(pv.weekly_msgs * (d + 1) / 7.0)::int);
  left_units := greatest(0, unlocked - w.chat_used);

  -- Дневная доля weekly_y: cumulative(round) — как dailyRewardY в клиенте.
  daily := round(pv.weekly_y * (d + 1) / 7.0)::int
         - case when d > 0 then round(pv.weekly_y * d / 7.0)::int else 0 end;
  reward := least(daily, greatest(0, pv.cap - w.earned));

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
      'weekLeft', left_units,
      'total', unlocked + w.chat_paid
    ),
    'claim', jsonb_build_object(
      'ready', w.last_claim is distinct from current_date,
      'daysLeft', case when w.last_claim = current_date then 1 else 0 end,
      'nextY', reward,
      'dailyY', daily,
      'nextMessages', pv.weekly_msgs,
      'yStalled', reward <= 0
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

/** Дневная награда: один раз в календарный день (UTC), с мягким потолком. */
create or replace function wallet_claim(p_device text)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  w user_wallets%rowtype;
  pv record;
  d integer;
  daily integer;
  reward integer;
begin
  perform wallet_ensure(p_device);
  -- Блокировка строки: два параллельных запроса не заберут награду дважды.
  select * into w from user_wallets where device_key = p_device for update;
  if w.last_claim = current_date then
    return jsonb_build_object('ok', false, 'reason', 'today', 'snapshot', wallet_snapshot(p_device));
  end if;

  select * into pv from wallet_plan_values(w.plan);
  d := extract(isodow from current_date)::int - 1;
  daily := round(pv.weekly_y * (d + 1) / 7.0)::int
         - case when d > 0 then round(pv.weekly_y * d / 7.0)::int else 0 end;
  reward := least(daily, greatest(0, pv.cap - w.earned));
  if reward <= 0 then
    return jsonb_build_object('ok', false, 'reason', 'stalled', 'snapshot', wallet_snapshot(p_device));
  end if;

  update user_wallets
     set balance = balance + reward,
         earned = earned + reward,
         last_claim = current_date,
         updated_at = now()
   where device_key = p_device;

  insert into wallet_events (device_key, amount, reason)
  values (p_device, -reward, 'дневная награда');

  return jsonb_build_object('ok', true, 'grant', reward, 'snapshot', wallet_snapshot(p_device));
end;
$$;

/** Списание Y (студия, игра). Сначала уходят заработанные, потом купленные. */
create or replace function wallet_spend(p_device text, p_amount integer, p_reason text)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  b integer;
  spend_id bigint;
begin
  if p_amount is null or p_amount <= 0 then
    return jsonb_build_object('ok', false, 'need', 0, 'snapshot', wallet_snapshot(p_device));
  end if;
  perform wallet_ensure(p_device);
  select balance into b from user_wallets where device_key = p_device for update;
  if b < p_amount then
    return jsonb_build_object('ok', false, 'need', p_amount - b, 'snapshot', wallet_snapshot(p_device));
  end if;
  update user_wallets
     set balance = balance - p_amount,
         earned = greatest(0, earned - p_amount),
         updated_at = now()
   where device_key = p_device;
  insert into wallet_events (device_key, amount, reason)
  values (p_device, p_amount, coalesce(nullif(trim(p_reason), ''), 'списание'))
  returning id into spend_id;
  -- spendId — квитанция: только по ней можно вернуть эти Y.
  return jsonb_build_object('ok', true, 'spendId', spend_id, 'snapshot', wallet_snapshot(p_device));
end;
$$;

/**
 * Возврат Y за неудачную генерацию — строго по квитанции списания.
 * Клиент не присылает сумму: иначе возврат был бы бесплатным печатным станком.
 */
drop function if exists wallet_refund(text, integer, text);
create or replace function wallet_refund(p_device text, p_spend_id bigint, p_reason text)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  e wallet_events%rowtype;
begin
  perform wallet_ensure(p_device);
  select * into e from wallet_events
   where id = p_spend_id and device_key = p_device
   for update;
  if not found or e.amount <= 0 or e.refunded then
    return jsonb_build_object('ok', false, 'snapshot', wallet_snapshot(p_device));
  end if;
  update wallet_events set refunded = true where id = e.id;
  update user_wallets
     set balance = balance + e.amount,
         updated_at = now()
   where device_key = p_device;
  insert into wallet_events (device_key, amount, reason, refund_of)
  values (
    p_device, -e.amount,
    'возврат: ' || coalesce(nullif(trim(p_reason), ''), 'сбой'),
    e.id
  );
  return jsonb_build_object('ok', true, 'snapshot', wallet_snapshot(p_device));
end;
$$;

/**
 * Списание сообщения чата. Цену и число единиц сервер берёт из ai_models,
 * а не из клиента: иначе флагман можно было бы отправить как дешёвую модель.
 */
create or replace function wallet_spend_chat(p_device text, p_api_id text)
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
  d integer;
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

  select coalesce(price_y, 1) into v_price
    from ai_models
   where kind = 'chat' and api_id = p_api_id and active
   limit 1;
  v_price := coalesce(v_price, 1);
  v_units := least(5, greatest(1, round(v_price)::int));

  d := extract(isodow from current_date)::int - 1;
  unlocked := least(pv.weekly_msgs, round(pv.weekly_msgs * (d + 1) / 7.0)::int);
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

/**
 * Возврат за неудачное сообщение — только по квитанции wallet_spend_chat и
 * ровно в тот карман, откуда списали. Повторный возврат запрещён.
 */
drop function if exists wallet_refund_chat(text, integer, integer, integer);
create or replace function wallet_refund_chat(p_device text, p_spend_id bigint)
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

  if s.cost_y > 0 then
    update user_wallets
       set balance = balance + s.cost_y,
           updated_at = now()
     where device_key = p_device;
    insert into wallet_events (device_key, amount, reason)
    values (p_device, -s.cost_y, 'возврат: чат');
  else
    update user_wallets
       set chat_used = greatest(0, chat_used - s.from_week),
           chat_paid = chat_paid + s.from_paid,
           updated_at = now()
     where device_key = p_device;
  end if;
  return jsonb_build_object('ok', true, 'snapshot', wallet_snapshot(p_device));
end;
$$;

/** Покупка пакета сообщений: цена и размер пака проверяются на сервере. */
create or replace function wallet_buy_chat(p_device text, p_pack text)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  w user_wallets%rowtype;
  pv record;
  msgs integer;
  base integer;
  cost integer;
begin
  perform wallet_ensure(p_device);
  select * into w from user_wallets where device_key = p_device for update;
  select * into pv from wallet_plan_values(w.plan);

  case p_pack
    when 'chat-100' then msgs := 100; base := 4;
    when 'chat-300' then msgs := 300; base := 11;
    when 'chat-1000' then msgs := 1000; base := 30;
    else
      return jsonb_build_object('ok', false, 'need', 0, 'error', 'unknown_pack', 'snapshot', wallet_snapshot(p_device));
  end case;

  cost := greatest(1, round(base * (1 - pv.discount))::int);
  if w.balance < cost then
    return jsonb_build_object('ok', false, 'need', cost - w.balance, 'snapshot', wallet_snapshot(p_device));
  end if;
  update user_wallets
     set balance = balance - cost,
         earned = greatest(0, earned - cost),
         chat_paid = chat_paid + msgs,
         updated_at = now()
   where device_key = p_device;
  insert into wallet_events (device_key, amount, reason)
  values (p_device, cost, 'чат: +' || msgs || ' сообщений в запас');
  return jsonb_build_object('ok', true, 'costY', cost, 'messages', msgs, 'snapshot', wallet_snapshot(p_device));
end;
$$;

/** Смена тарифа: только админ (edge-function сверяет ADMIN_PASSWORD). */
create or replace function wallet_set_plan(p_device text, p_plan text)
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
  update user_wallets set plan = p_plan, updated_at = now() where device_key = p_device;
  return jsonb_build_object('ok', true, 'snapshot', wallet_snapshot(p_device));
end;
$$;

/** Сброс (админ): обнуляет баланс и квоты устройства. */
create or replace function wallet_reset(p_device text)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
begin
  perform wallet_ensure(p_device);
  update user_wallets
     set balance = 0, earned = 0, chat_used = 0, chat_paid = 0,
         last_claim = null, welcome_given = true, updated_at = now()
   where device_key = p_device;
  delete from wallet_chat_spends where device_key = p_device;
  delete from wallet_events where device_key = p_device;
  return jsonb_build_object('ok', true, 'snapshot', wallet_snapshot(p_device));
end;
$$;

-- RPC не должны вызываться с anon-ключом напрямую: только service_role из
-- edge-function wallet-api. Иначе смысл серверного кошелька пропадает.
do $$
declare
  fn text;
begin
  foreach fn in array array[
    'wallet_week_key()',
    'wallet_plan_values(text)',
    'wallet_ensure(text)',
    'wallet_snapshot(text)',
    'wallet_claim(text)',
    'wallet_spend(text,integer,text)',
    'wallet_refund(text,bigint,text)',
    'wallet_spend_chat(text,text)',
    'wallet_refund_chat(text,bigint)',
    'wallet_buy_chat(text,text)',
    'wallet_set_plan(text,text)',
    'wallet_reset(text)'
  ] loop
    execute format('revoke all on function %s from public', fn);
    execute format('revoke all on function %s from anon, authenticated', fn);
    execute format('grant execute on function %s to service_role', fn);
  end loop;
end;
$$;
