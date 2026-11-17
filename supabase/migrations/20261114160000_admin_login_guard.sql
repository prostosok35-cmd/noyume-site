-- Защита админки от перебора пароля.
--
-- ADMIN_PASSWORD — единственный секрет admin-api, поэтому до этой миграции
-- подбирать его можно было без ограничений: каждый неверный Bearer получал
-- 401, и попытки нигде не учитывались. Теперь admin-api перед сравнением
-- пароля зовёт admin_auth_check, а после неверного — admin_auth_fail:
--   • 5 неверных попыток с одного IP в течение 15 минут;
--   • затем блокировка на 30 минут (даже верный пароль не проходит);
--   • успешный вход сбрасывает счётчик.
-- Таблица и функции закрыты от anon/authenticated: вызывает только
-- edge-функция сервисным ключом.

create table if not exists public.admin_auth_attempts (
  ip text primary key,
  failures integer not null default 0,
  window_started_at timestamptz not null default now(),
  blocked_until timestamptz,
  updated_at timestamptz not null default now(),
  constraint admin_auth_attempts_ip_len
    check (char_length(ip) between 1 and 64),
  constraint admin_auth_attempts_failures_nonnegative
    check (failures >= 0)
);

alter table public.admin_auth_attempts enable row level security;
-- Политик нет: таблица нужна только SECURITY DEFINER-функциям и service_role.
revoke all on table public.admin_auth_attempts from public, anon, authenticated;

/**
 * Можно ли пробовать пароль с этого IP.
 * Возврат: {allowed:true, attemptsLeft?} либо
 *          {allowed:false, retryAfter:<секунды>}.
 */
create or replace function public.admin_auth_check(p_ip text)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_ip text := btrim(coalesce(p_ip, ''));
  v_failures integer;
  v_window timestamptz;
  v_blocked timestamptz;
  v_now timestamptz := now();
  v_window_seconds constant integer := 900;  -- 15 минут
  v_block_seconds constant integer := 1800;  -- 30 минут
  v_max_failures constant integer := 5;
begin
  -- Без IP не блокируем: иначе один сломанный прокси заблокировал бы всех.
  if v_ip = '' or char_length(v_ip) > 64 then
    return jsonb_build_object('allowed', true);
  end if;

  -- Один замок на IP: check/fail/success не теряют параллельные попытки.
  perform pg_advisory_xact_lock(hashtextextended('admin_auth:' || v_ip, 0));

  select failures, window_started_at, blocked_until
    into v_failures, v_window, v_blocked
    from public.admin_auth_attempts
   where ip = v_ip;

  if not found then
    return jsonb_build_object('allowed', true);
  end if;

  if v_blocked is not null and v_blocked > v_now then
    return jsonb_build_object(
      'allowed', false,
      'retryAfter', ceil(extract(epoch from (v_blocked - v_now)))::integer
    );
  end if;

  -- Окно истекло — старые неудачи больше не считаются.
  if v_window < v_now - make_interval(secs => v_window_seconds) then
    delete from public.admin_auth_attempts where ip = v_ip;
    return jsonb_build_object('allowed', true);
  end if;

  -- Строка осталась от прошлой версии/ручной правки: доводим до блокировки.
  if v_failures >= v_max_failures then
    update public.admin_auth_attempts
       set blocked_until = v_now + make_interval(secs => v_block_seconds),
           updated_at = v_now
     where ip = v_ip;
    return jsonb_build_object('allowed', false, 'retryAfter', v_block_seconds);
  end if;

  return jsonb_build_object(
    'allowed', true,
    'attemptsLeft', v_max_failures - v_failures
  );
end;
$$;

/**
 * Учесть неверный пароль. После пятой неудачи ставит блокировку.
 * Возврат: {allowed:bool, failures, attemptsLeft, retryAfter}.
 */
create or replace function public.admin_auth_fail(p_ip text)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_ip text := btrim(coalesce(p_ip, ''));
  v_failures integer;
  v_window timestamptz;
  v_blocked timestamptz;
  v_now timestamptz := now();
  v_window_seconds constant integer := 900;  -- 15 минут
  v_block_seconds constant integer := 1800;  -- 30 минут
  v_max_failures constant integer := 5;
begin
  if v_ip = '' or char_length(v_ip) > 64 then
    return jsonb_build_object('allowed', false, 'reason', 'no_ip');
  end if;

  perform pg_advisory_xact_lock(hashtextextended('admin_auth:' || v_ip, 0));

  select failures, window_started_at, blocked_until
    into v_failures, v_window, v_blocked
    from public.admin_auth_attempts
   where ip = v_ip;

  if not found then
    insert into public.admin_auth_attempts (ip, failures, window_started_at, updated_at)
    values (v_ip, 1, v_now, v_now);
    return jsonb_build_object(
      'allowed', true,
      'failures', 1,
      'attemptsLeft', v_max_failures - 1,
      'retryAfter', 0
    );
  end if;

  if v_window < v_now - make_interval(secs => v_window_seconds) then
    v_failures := 0;
    v_window := v_now;
    v_blocked := null;
  end if;

  v_failures := v_failures + 1;
  if v_failures >= v_max_failures then
    v_blocked := v_now + make_interval(secs => v_block_seconds);
  else
    v_blocked := null;
  end if;

  update public.admin_auth_attempts
     set failures = v_failures,
         window_started_at = v_window,
         blocked_until = v_blocked,
         updated_at = v_now
   where ip = v_ip;

  return jsonb_build_object(
    'allowed', v_blocked is null,
    'failures', v_failures,
    'attemptsLeft', greatest(0, v_max_failures - v_failures),
    'retryAfter', case when v_blocked is null then 0 else v_block_seconds end
  );
end;
$$;

/** Успешный вход: снимает накопленные неудачи с этого IP. */
create or replace function public.admin_auth_success(p_ip text)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_ip text := btrim(coalesce(p_ip, ''));
begin
  if v_ip = '' or char_length(v_ip) > 64 then
    return jsonb_build_object('ok', true);
  end if;

  perform pg_advisory_xact_lock(hashtextextended('admin_auth:' || v_ip, 0));
  delete from public.admin_auth_attempts where ip = v_ip;
  return jsonb_build_object('ok', true);
end;
$$;

revoke all on function public.admin_auth_check(text) from public, anon, authenticated;
revoke all on function public.admin_auth_fail(text) from public, anon, authenticated;
revoke all on function public.admin_auth_success(text) from public, anon, authenticated;
grant execute on function public.admin_auth_check(text) to service_role;
grant execute on function public.admin_auth_fail(text) to service_role;
grant execute on function public.admin_auth_success(text) to service_role;

comment on table public.admin_auth_attempts is
  'Неудачные попытки входа в админку по IP для защиты от перебора пароля.';
comment on function public.admin_auth_check(text) is
  'Проверяет блокировку IP: 5 неудач за 15 минут → 30 минут блокировки.';
comment on function public.admin_auth_fail(text) is
  'Учитывает неверный пароль и при пятой неудаче блокирует IP на 30 минут.';
comment on function public.admin_auth_success(text) is
  'Сбрасывает счётчик неудач после успешного входа.';
