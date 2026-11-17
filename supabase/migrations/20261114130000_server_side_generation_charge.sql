-- Серверное списание для студии и игры + закрытие клиентских RPC.
--
-- До этой миграции Y за картинки/правки/видео/музыку/TTS списывал клиент
-- через wallet-api, а ai-proxy только проверял Origin и суточную квоту.
-- Прямой POST в прокси (Origin подделывается) получал результат без списания,
-- а клиентский refund позволял вернуть Y уже после успешной генерации.
--
-- Теперь сумму считает edge-функция (priceFor из общего _shared/economy.ts),
-- а SQL только атомарно списывает её и выдаёт квитанцию. Клиентские действия
-- spend/refund/refund-chat из wallet-api удалены, сами RPC доступны только
-- service_role — то есть только edge-функциям с сервисным ключом.

create or replace function public.wallet_spend_amount(
  p_device text,
  p_amount integer,
  p_reason text default ''
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  w user_wallets%rowtype;
  cost integer;
  spend_id bigint;
begin
  perform wallet_ensure(p_device);

  -- Блокировка строки: два параллельных запроса не уведут баланс в минус.
  select * into w from user_wallets where device_key = p_device for update;

  -- Сумму присылает только edge-функция; всё равно клампим, чтобы ошибка
  -- в цене модели не списала миллион.
  cost := least(100000, greatest(1, coalesce(p_amount, 0)));

  if w.balance < cost then
    return jsonb_build_object(
      'ok', false,
      'need', cost - w.balance,
      'snapshot', wallet_snapshot(p_device)
    );
  end if;

  update user_wallets
     set balance = balance - cost,
         earned = greatest(0, earned - cost),
         updated_at = now()
   where device_key = p_device;

  insert into wallet_events (device_key, amount, reason)
  values (p_device, cost, coalesce(nullif(trim(p_reason), ''), 'списание'))
  returning id into spend_id;

  return jsonb_build_object(
    'ok', true,
    'spendId', spend_id,
    'costY', cost,
    'snapshot', wallet_snapshot(p_device)
  );
end;
$$;

/**
 * Возврат по квитанции: баланс и «заработанная» часть восстанавливаются
 * вместе, иначе возврат с сервера превращал заработанные Y в купленные и
 * уменьшал доступный потолок следующей награды.
 */
create or replace function public.wallet_refund(
  p_device text,
  p_spend_id bigint,
  p_reason text
)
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
         earned = least(balance + e.amount, earned + e.amount),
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

-- Прямые RPC с anon/authenticated ключом обходили бы Origin-проверку edge-
-- функций и могли вызывать refund/spend без всякой связи с генерацией.
-- Оставляем только service_role: wallet-api, ai-proxy и game-api ходят с ним.
revoke execute on function public.wallet_ensure(text) from public, anon, authenticated;
revoke execute on function public.wallet_snapshot(text) from public, anon, authenticated;
revoke execute on function public.wallet_claim(text) from public, anon, authenticated;
revoke execute on function public.wallet_spend(text, integer, text) from public, anon, authenticated;
revoke execute on function public.wallet_refund(text, bigint, text) from public, anon, authenticated;
revoke execute on function public.wallet_spend_chat(text, text) from public, anon, authenticated;
revoke execute on function public.wallet_refund_chat(text, bigint) from public, anon, authenticated;
revoke execute on function public.wallet_buy_chat(text, text) from public, anon, authenticated;
revoke execute on function public.wallet_set_plan(text, text) from public, anon, authenticated;
revoke execute on function public.wallet_reset(text) from public, anon, authenticated;
revoke execute on function public.wallet_plan_values(text) from public, anon, authenticated;
revoke execute on function public.wallet_spend_amount(text, integer, text) from public, anon, authenticated;

grant execute on function public.wallet_ensure(text) to service_role;
grant execute on function public.wallet_snapshot(text) to service_role;
grant execute on function public.wallet_claim(text) to service_role;
grant execute on function public.wallet_spend(text, integer, text) to service_role;
grant execute on function public.wallet_refund(text, bigint, text) to service_role;
grant execute on function public.wallet_spend_chat(text, text) to service_role;
grant execute on function public.wallet_refund_chat(text, bigint) to service_role;
grant execute on function public.wallet_buy_chat(text, text) to service_role;
grant execute on function public.wallet_set_plan(text, text) to service_role;
grant execute on function public.wallet_reset(text) to service_role;
grant execute on function public.wallet_plan_values(text) to service_role;
grant execute on function public.wallet_spend_amount(text, integer, text) to service_role;

-- Игровые мутации тоже должны идти через game-api, а не напрямую из консоли.
revoke execute on function public.game_tap(text, int) from public, anon, authenticated;
revoke execute on function public.game_unlock(text, uuid) from public, anon, authenticated;
revoke execute on function public.game_boost(text, int) from public, anon, authenticated;
grant execute on function public.game_tap(text, int) to service_role;
grant execute on function public.game_unlock(text, uuid) to service_role;
grant execute on function public.game_boost(text, int) to service_role;
