-- Серверная отметка «возраст подтверждён» для 18+ моделей.
--
-- Клиентское localStorage-переключатель ничего не доказывал: прямой POST в
-- ai-proxy с adult-моделью проходил без возрастного экрана. Теперь флаг
-- живёт в user_wallets и выставляется только через wallet-api после явного
-- подтверждения. ai-proxy проверяет его перед adult-моделью.
--
-- Это не юридическая верификация возраста (её может дать только внешний
-- провайдер/платёж), а серверный барьер: без подтверждения adult-модель
-- получает 403, а не доходит до провайдера. Флаг принадлежит устройству,
-- поэтому очистка localStorage не открывает 18+ заново.

begin;

alter table public.user_wallets
  add column if not exists adult_ok boolean not null default false;

create or replace function public.wallet_adult_set(p_device text, p_ok boolean)
returns boolean
language plpgsql
security definer
set search_path = public
as $$
declare
  v_ok boolean;
begin
  update user_wallets
     set adult_ok = coalesce(p_ok, false),
         updated_at = now()
   where device_key = p_device;

  select adult_ok into v_ok
    from user_wallets
   where device_key = p_device;

  return coalesce(v_ok, false);
end;
$$;

comment on function public.wallet_adult_set(text, boolean) is
  'Ставит серверный флаг подтверждения возраста для устройства; вызывает wallet-api.';

revoke all on function public.wallet_adult_set(text, boolean) from public, anon, authenticated;
grant execute on function public.wallet_adult_set(text, boolean) to service_role;

commit;
