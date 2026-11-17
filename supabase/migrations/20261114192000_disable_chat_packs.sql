-- Пакеты сообщений отключены.
--
-- Причина: единица пака (0,04 Y) не связана с токенами. Длинное сообщение
-- Grok стоило до 0,94 ₽, а пакет продавал его за 0,12 Y. Теперь бесплатная
-- недельная квота остаётся маркетинговым лимитом, а всё сверх неё списывается
-- с Y по цене модели (`wallet_spend_chat`).
--
-- Функцию не удаляем: старая вкладка может её вызвать. Возвращаем понятный
-- отказ и свежий снимок, ничего не списывая.

create or replace function public.wallet_buy_chat(p_device text, p_pack text)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
begin
  perform public.wallet_ensure(p_device);
  return jsonb_build_object(
    'ok', false,
    'error', 'disabled',
    'need', 0,
    'snapshot', public.wallet_snapshot(p_device)
  );
end;
$$;

comment on function public.wallet_buy_chat(text, text) is
  'Отключено: пакеты сообщений заменены оплатой Y по цене модели.';
