-- Welcome для нового кошелька: 10 Y генерации + 7 Y чата.
--
-- Было 20 Y чата. Вместе с бесплатным созданием кошелька это давало
-- «20 ₽ за новый ключ»: скрипт мог менять x-device-key и получать новый
-- запас. Лимит 5 новых кошельков на IP в сутки уже ограничивает размах,
-- а 7 Y совпадают с потолком накопления подарка на Free.
--
-- Уже существующие кошельки не трогаем: welcome_given у них true.

begin;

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
         chat_balance_kopecks = chat_balance_kopecks + 700,
         chat_balance = (chat_balance_kopecks + 700) / 100,
         welcome_given = true,
         updated_at = now()
   where device_key = p_device and welcome_given = false;

  update user_wallets
     set earned = least(earned, balance)
   where device_key = p_device;

  update user_wallets w
     set chat_budget_day = current_date,
         chat_budget_used = 0,
         chat_budget_unlocked = (select daily_chat_y from wallet_plan_values(w.plan)),
         chat_used = 0,
         chat_unlocked = 0,
         updated_at = now()
   where device_key = p_device
     and chat_budget_day is distinct from current_date;

  update user_wallets
     set chat_cost_day = current_date,
         chat_cost_used = 0,
         updated_at = now()
   where device_key = p_device
     and chat_cost_day is distinct from current_date;
end;
$$;

comment on function public.wallet_ensure(text) is
  'Создаёт кошелёк и выдаёт welcome 10 Y генерации + 7 Y чата; сбрасывает суточные счётчики.';

commit;
