-- 18+ на паках и отдельная цена «в единицах квоты» для тяжёлых моделей чата.
--
-- Зачем:
-- 1) products.is_adult помечает пак как 18+. Витрина и карточка пака не
--    показывают обложку/превью без включённого режима 18+, а админка ставит
--    флаг галочкой. Раньше 18+ был только у чат-персонажей и моделей, поэтому
--    взрослый пак мог спокойно висеть в общем списке.
-- 2) ai_models.quota_units отделяет «сколько стоит реплика в Y» от «сколько
--    бесплатных сообщений она съедает». Grok 4.6 остаётся в каталоге, но его
--    реплика расходует 3 единицы недельной квоты, а не 2 по цене: так дорогая
--    модель не выедает бесплатный пакет быстрее, чем кажется пользователю.
--    Сверх квоты цена по-прежнему берётся из price_y.

alter table products
  add column if not exists is_adult boolean not null default false;

comment on column products.is_adult is
  'Пак 18+: обложка и превью скрываются без подтверждённого взрослого режима.';

alter table ai_models
  add column if not exists quota_units integer
    check (quota_units is null or quota_units between 1 and 20);

comment on column ai_models.quota_units is
  'Сколько единиц недельной квоты чата списывает одна реплика. NULL — считать по price_y (старое поведение).';

-- Значения по умолчанию: обычные модели — 1 единица, средние — 2,
-- флагманы — 3. Дальше владелец может править это в админке.
update ai_models
   set quota_units = 1
 where kind = 'chat' and quota_units is null;

update ai_models
   set quota_units = 2
 where kind = 'chat'
   and provider = 'ofox'
   and api_id = 'deepseek/deepseek-v4.1-flash';

update ai_models
   set quota_units = 3
 where kind = 'chat'
   and provider = 'ofox'
   and api_id in ('x-ai/grok-4.6', 'minimax/minimax-m3');

-- wallet_spend_chat: берём quota_units, если он задан, иначе старое правило
-- (цена в Y, зажатая в 1..5). Цена сверх квоты остаётся из price_y.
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

  select coalesce(price_y, 1),
         coalesce(quota_units, least(5, greatest(1, round(coalesce(price_y, 1))::int)))
    into v_price, v_units
    from ai_models
   where kind = 'chat' and api_id = p_api_id and active
   limit 1;
  v_price := coalesce(v_price, 1);
  v_units := coalesce(v_units, 1);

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
    'ok', true, 'spendId', spend_id, 'costY', cost, 'units', v_units,
    'fromWeek', 0, 'fromPaid', 0,
    'snapshot', wallet_snapshot(p_device)
  );
end;
$$;
