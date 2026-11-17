-- Лимит создания новых кошельков.
--
-- До этой миграции любой новый x-device-key получал кошелёк и welcome 10 Y:
-- ключ генерируется в localStorage, поэтому «новое устройство» делалось
-- очисткой storage. Теперь создание нового кошелька проходит через
-- wallet_guard_bootstrap:
--   • не больше 5 новых кошельков с одного IP за календарный день (UTC);
--   • не больше 200 новых кошельков на весь проект за день.
-- Существующие кошельки проверку не проходят и работают как раньше.
--
-- Ограничение — не единственная защита: оно не заменяет аккаунт/капчу, но
-- не даёт бесконечно накручивать welcome-бонус с одного адреса и задаёт
-- верхнюю границу подарков на сутки.

create table if not exists public.wallet_bootstraps (
  device_key text primary key,
  ip text not null,
  day date not null default current_date,
  created_at timestamptz not null default now(),
  constraint wallet_bootstraps_device_len
    check (char_length(device_key) between 8 and 128),
  constraint wallet_bootstraps_ip_len
    check (char_length(ip) between 1 and 64)
);

-- Считаем сначала «IP за день», затем общий дневной итог.
create index if not exists idx_wallet_bootstraps_day_ip
  on public.wallet_bootstraps (day, ip);
create index if not exists idx_wallet_bootstraps_day
  on public.wallet_bootstraps (day);

alter table public.wallet_bootstraps enable row level security;
-- Политик нет: таблица нужна только SECURITY DEFINER-функции и service_role.
revoke all on table public.wallet_bootstraps from public, anon, authenticated;

/**
 * Пропустить создание кошелька или отказать.
 *
 * Вызывается ТОЛЬКО из edge-функций с service_role до wallet_snapshot /
 * wallet_claim / wallet_spend_*; сам wallet_ensure остаётся прежним, поэтому
 * прямые RPC из браузера по-прежнему невозможны.
 *
 * Возврат:
 *   {ok:true, created:false}                 — кошелёк уже существует;
 *   {ok:true, created:true, ipUsed, ...}     — создан и welcome начислен;
 *   {ok:false, reason:"ip_limit"}            — 5 новых с этого IP за день;
 *   {ok:false, reason:"global_limit"}        — 200 новых за день на проект;
 *   {ok:false, reason:"no_ip"|"bad_device"}  — некорректный запрос.
 *
 * Транзакционный advisory lock сериализует создания за день: без него два
 * параллельных запроса могли бы оба пройти проверку лимита.
 */
create or replace function public.wallet_guard_bootstrap(
  p_device text,
  p_ip text
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_ip text := btrim(coalesce(p_ip, ''));
  v_ip_limit constant integer := 5;
  v_global_limit constant integer := 200;
  v_exists boolean;
  v_ip_used integer;
  v_global_used integer;
begin
  if p_device is null or char_length(p_device) < 8 or char_length(p_device) > 128 then
    return jsonb_build_object('ok', false, 'reason', 'bad_device');
  end if;
  if v_ip = '' or char_length(v_ip) > 64 then
    return jsonb_build_object('ok', false, 'reason', 'no_ip');
  end if;

  -- Уже существующий кошелёк не тратит лимит и не получает welcome повторно.
  select exists(
    select 1 from public.user_wallets where device_key = p_device
  ) into v_exists;
  if v_exists then
    return jsonb_build_object('ok', true, 'created', false);
  end if;

  -- Один замок на календарный день: сериализует проверку и вставку.
  perform pg_advisory_xact_lock(
    hashtextextended('wallet_bootstrap:' || current_date::text, 0)
  );

  -- Пока ждали замок, другой запрос мог создать этот кошелёк.
  select exists(
    select 1 from public.user_wallets where device_key = p_device
  ) into v_exists;
  if v_exists then
    return jsonb_build_object('ok', true, 'created', false);
  end if;

  select count(*) into v_ip_used
    from public.wallet_bootstraps
   where day = current_date and ip = v_ip;
  if v_ip_used >= v_ip_limit then
    return jsonb_build_object(
      'ok', false,
      'reason', 'ip_limit',
      'ipUsed', v_ip_used,
      'ipLimit', v_ip_limit
    );
  end if;

  select count(*) into v_global_used
    from public.wallet_bootstraps
   where day = current_date;
  if v_global_used >= v_global_limit then
    return jsonb_build_object(
      'ok', false,
      'reason', 'global_limit',
      'globalUsed', v_global_used,
      'globalLimit', v_global_limit
    );
  end if;

  insert into public.wallet_bootstraps (device_key, ip, day)
  values (p_device, v_ip, current_date);

  -- Welcome и недельный сброс делает существующая функция; она идемпотентна.
  perform public.wallet_ensure(p_device);

  return jsonb_build_object(
    'ok', true,
    'created', true,
    'ipUsed', v_ip_used + 1,
    'ipLimit', v_ip_limit,
    'globalUsed', v_global_used + 1,
    'globalLimit', v_global_limit
  );
exception
  when unique_violation then
    -- Параллельный запрос уже вставил строку: кошелёк создан им.
    return jsonb_build_object('ok', true, 'created', false);
end;
$$;

revoke all on function public.wallet_guard_bootstrap(text, text)
  from public, anon, authenticated;
grant execute on function public.wallet_guard_bootstrap(text, text)
  to service_role;

comment on table public.wallet_bootstraps is
  'Новые кошельки по IP/дню для защиты welcome-бонуса от накрутки.';
comment on function public.wallet_guard_bootstrap(text, text) is
  'Проверяет лимит 5 новых кошельков/IP/день и 200 на проект/день.';
