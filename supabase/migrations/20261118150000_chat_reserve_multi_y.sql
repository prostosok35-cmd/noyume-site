-- Дорогая реплика может стоить больше 200 копеек. Раньше резерв в этом
-- случае добавлял только 1 Y чата и всё равно отказывал, даже если у
-- пользователя лежало 10–20 Y. Теперь из запаса берётся столько Y, сколько
-- реально нужно: 1 Y покрывает до 200 копеек, лишнее округляется вверх.
--
-- Пример: бюджет дня кончился, реплика стоит 350 копеек → 2 Y чата
-- (400 копеек покрытия), а не ошибка «бюджет закончился».
-- Если запаса не хватает, возвращается точная нехватка в `need`.

begin;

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
  from_chat integer;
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
  from_chat := 0;
  covered := from_budget;

  -- Купленный Y чата: 1 Y покрывает до 200 копеек. Дорогая реплика
  -- забирает несколько Y сразу, иначе она была бы недоступна при любом
  -- запасе, если не помещается в дневной бюджет.
  if covered < requested and w.chat_balance > 0 then
    from_chat := least(
      w.chat_balance,
      ceil((requested - covered)::numeric / 200)::integer
    );
    covered := covered + from_chat * 200;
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
         chat_balance = chat_balance - from_chat,
         updated_at = now()
   where device_key = p_device;

  insert into wallet_chat_charges
    (device_key, reserved_kopecks, from_budget, from_chat)
  values
    (p_device, covered, from_budget, from_chat)
  returning id into charge_id;

  if from_chat > 0 then
    insert into wallet_events (device_key, amount, reason)
    values (p_device, from_chat, 'чат: из запаса Y чата');
  end if;

  return jsonb_build_object(
    'ok', true,
    'chargeId', charge_id,
    'reserved', covered,
    'fromBudget', from_budget,
    'fromChat', from_chat,
    'snapshot', wallet_snapshot(p_device)
  );
end;
$$;

comment on function public.wallet_chat_reserve(text, integer) is
  'Резервирует верхнюю оценку реплики из дневного бюджета и запаса Y чата (1 Y = до 200 копеек, можно несколько).';

commit;
