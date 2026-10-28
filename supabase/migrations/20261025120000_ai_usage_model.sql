-- Расход AI по моделям.
--
-- Зачем: ai_usage хранил только kind, поэтому было видно «чат / картинки», но
-- не видно, КАКАЯ модель жжёт деньги владельца. Для админского раздела
-- «Расход AI» нужен разрез по моделям и устройствам.
--
-- Ключ строки становится (day, device_key, kind, model). Лимит устройства при
-- этом по-прежнему считается ПОВЕРХ моделей — суммой за сутки по kind: иначе
-- квоту обходили бы простой сменой модели в меню чата.
--
-- Совместимость с уже задеплоенным ai-proxy: у новой функции параметр
-- p_model имеет DEFAULT '', поэтому старый вызов из пяти именованных
-- аргументов продолжает работать (пишет строку с пустой моделью) до деплоя
-- новой версии прокси.

alter table public.ai_usage
  add column if not exists model text not null default '';

alter table public.ai_usage
  drop constraint if exists ai_usage_day_device_kind_key;

alter table public.ai_usage
  drop constraint if exists ai_usage_day_device_kind_model_key;

alter table public.ai_usage
  add constraint ai_usage_day_device_kind_model_key
  unique (day, device_key, kind, model);

-- Быстрый разрез «что жгло деньги в этот день».
create index if not exists ai_usage_day_model_ix
  on public.ai_usage (day, model);

drop function if exists public.ai_usage_consume(text, text, text, integer, integer);

create function public.ai_usage_consume(
  p_device text,
  p_ip text,
  p_kind text,
  p_device_limit integer,
  p_ip_limit integer,
  p_model text default ''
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
  v_model text := left(coalesce(p_model, ''), 120);
  v_used_device integer;
  v_used_ip integer;
  v_ok boolean;
begin
  insert into public.ai_usage as u (day, device_key, ip, kind, model, requests)
  values (v_today, v_device, v_ip, v_kind, v_model, 1)
  on conflict (day, device_key, kind, model) do update
    set requests = u.requests + 1,
        ip = excluded.ip,
        updated_at = now();

  -- Квота устройства — сумма по ВСЕМ моделям этого kind за сутки, а не по
  -- одной строке: смена модели в меню не должна обнулять лимит.
  select coalesce(sum(a.requests), 0)::integer
    into v_used_device
    from public.ai_usage a
   where a.day = v_today
     and a.device_key = v_device
     and a.kind = v_kind;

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
       and a.kind = v_kind
       and a.model = v_model;
    v_used_device := greatest(v_used_device - 1, 0);
    v_used_ip := greatest(v_used_ip - 1, 0);
  end if;

  return query select v_ok, v_used_device, v_used_ip, p_device_limit, p_ip_limit;
end;
$$;

revoke all on function public.ai_usage_consume(text, text, text, integer, integer, text)
  from public, anon, authenticated;
grant execute on function public.ai_usage_consume(text, text, text, integer, integer, text)
  to service_role;

comment on column public.ai_usage.model is
  'Реальный id модели провайдера (без алиаса) — по нему админка показывает, какая модель жжёт деньги.';
