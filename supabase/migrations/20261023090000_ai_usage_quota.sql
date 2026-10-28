-- Суточные квоты вызовов AI — денежный предохранитель владельца.
--
-- Зачем: anon-ключ Supabase лежит в JS-бандле и публичен по определению, поэтому
-- до появления настоящего входа edge-function ai-proxy мог дёргать кто угодно:
-- один curl — и платит владелец сайта, а не пользователь. Ключи провайдеров
-- утекать не могут (они только в Secrets), но счёт за них — может.
--
-- Что даёт таблица: прокси на каждый платный вызов спрашивает разрешение у
-- ai_usage_consume() и падает с 429, когда исчерпаны лимиты по устройству
-- (x-device-key) или по IP. Инкремент и проверка — один SQL-оператор, поэтому
-- параллельные вызовы не проскакивают мимо лимита пачкой.
--
-- Доступ: только service_role (прокси). anon/authenticated таблицу не видят —
-- иначе лимит можно было бы «обнулить» из браузера.

create table if not exists public.ai_usage (
  id bigint generated always as identity primary key,
  day date not null default ((now() at time zone 'utc')::date),
  device_key text not null,
  ip text not null default 'unknown',
  kind text not null,
  requests integer not null default 0,
  updated_at timestamptz not null default now(),
  constraint ai_usage_day_device_kind_key unique (day, device_key, kind)
);

-- Суточная сумма по IP: быстрый подсчёт для лимита «на сеть».
create index if not exists ai_usage_day_ip_ix
  on public.ai_usage (day, ip);

alter table public.ai_usage enable row level security;
revoke all on table public.ai_usage from anon, authenticated;

/**
 * Отметить вызов и сказать, разрешён ли он.
 * Возвращает allowed=false, когда превышен лимит устройства ИЛИ сети; при
 * отказе инкремент откатывается, чтобы счётчик не уезжал в бесконечность.
 */
create or replace function public.ai_usage_consume(
  p_device text,
  p_ip text,
  p_kind text,
  p_device_limit integer,
  p_ip_limit integer
)
returns table (
  allowed boolean,
  used_device integer,
  used_ip integer,
  device_limit integer,
  ip_limit integer
)
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_today date := (now() at time zone 'utc')::date;
  v_device text := left(coalesce(p_device, ''), 128);
  v_ip text := left(coalesce(p_ip, 'unknown'), 64);
  v_kind text := left(coalesce(p_kind, 'chat'), 32);
  v_used_device integer;
  v_used_ip integer;
  v_ok boolean;
begin
  insert into public.ai_usage as u (day, device_key, ip, kind, requests)
  values (v_today, v_device, v_ip, v_kind, 1)
  on conflict (day, device_key, kind) do update
    set requests = u.requests + 1,
        ip = excluded.ip,
        updated_at = now()
  returning requests into v_used_device;

  select coalesce(sum(a.requests), 0)::integer
    into v_used_ip
    from public.ai_usage a
   where a.day = v_today and a.ip = v_ip;

  v_ok := v_used_device <= p_device_limit and v_used_ip <= p_ip_limit;

  if not v_ok then
    update public.ai_usage a
       set requests = greatest(a.requests - 1, 0),
           updated_at = now()
     where a.day = v_today
       and a.device_key = v_device
       and a.kind = v_kind;
    v_used_device := greatest(v_used_device - 1, 0);
    v_used_ip := greatest(v_used_ip - 1, 0);
  end if;

  return query select v_ok, v_used_device, v_used_ip, p_device_limit, p_ip_limit;
end;
$$;

revoke all on function public.ai_usage_consume(text, text, text, integer, integer)
  from public, anon, authenticated;
grant execute on function public.ai_usage_consume(text, text, text, integer, integer)
  to service_role;

comment on table public.ai_usage is
  'Суточные вызовы AI по устройствам и IP: прокси не пускает дальше квоты, чтобы публичный anon-ключ нельзя было использовать для слива денег владельца.';
