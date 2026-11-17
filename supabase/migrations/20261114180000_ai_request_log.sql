-- Журнал платных AI-запросов: токены, фактическая себестоимость и списание.
--
-- Зачем: `ai_usage` считает только число вызовов, поэтому нельзя ответить,
-- сколько стоил конкретный запрос и какая модель съедает маржу. Здесь —
-- одна строка на каждый обработанный запрос: модель, токены, USD, Y и путь
-- списания (недельная квота / пакет / Y / админ).
--
-- Приватность: промпты, ответы, ключи и любые пользовательские тексты сюда
-- НЕ пишутся. meta — только служебные числа (units, max_tokens, статус
-- провайдера, refunded). Таблица доступна только service_role: anon и
-- authenticated не читают и не пишут, RLS включён без политик.

create table if not exists public.ai_request_log (
  id bigint generated always as identity primary key,
  created_at timestamptz not null default now(),
  day date not null default ((now() at time zone 'utc')::date),
  device_key text not null default '',
  ip text not null default 'unknown',
  is_admin boolean not null default false,
  kind text not null default 'chat',
  provider text,
  model_api_id text not null,
  model_label text,
  prompt_tokens integer check (prompt_tokens is null or prompt_tokens >= 0),
  completion_tokens integer check (completion_tokens is null or completion_tokens >= 0),
  total_tokens integer generated always as (
    coalesce(prompt_tokens, 0) + coalesce(completion_tokens, 0)
  ) stored,
  cost_usd numeric(18, 10) check (cost_usd is null or cost_usd >= 0),
  cost_rub numeric(18, 8) check (cost_rub is null or cost_rub >= 0),
  charged_y numeric(14, 4) not null default 0 check (charged_y >= 0),
  charge_path text not null default 'none',
  status text not null default 'ok',
  latency_ms integer check (latency_ms is null or latency_ms >= 0),
  wallet_spend_id bigint,
  meta jsonb not null default '{}'::jsonb
);

comment on table public.ai_request_log is
  'Один платный AI-запрос: токены, себестоимость, списанные Y и путь списания. Без промптов и ответов.';
comment on column public.ai_request_log.cost_usd is
  'Фактическая себестоимость у провайдера в USD (usage × ставка за 1M или цена генерации).';
comment on column public.ai_request_log.cost_rub is
  'Та же себестоимость в рублях с FX и долей сбоев (COST_FACTOR), для отчётов.';
comment on column public.ai_request_log.charged_y is
  'Сколько Y реально списано с баланса; квота и пакет списывают units, а не Y.';
comment on column public.ai_request_log.charge_path is
  'week | pack | mixed | y | admin | none — откуда взяли оплату.';
comment on column public.ai_request_log.meta is
  'Служебные числа: units, from_week, from_paid, max_tokens, provider_status, refunded. Не класть prompt/response/ключи.';

create index if not exists ai_request_log_created_ix
  on public.ai_request_log (created_at desc);

create index if not exists ai_request_log_day_model_ix
  on public.ai_request_log (day, model_api_id);

create index if not exists ai_request_log_device_ix
  on public.ai_request_log (device_key, created_at desc);

create index if not exists ai_request_log_status_ix
  on public.ai_request_log (status, created_at desc)
  where status <> 'ok';

alter table public.ai_request_log enable row level security;
revoke all on table public.ai_request_log from anon, authenticated;
grant select, insert on table public.ai_request_log to service_role;
grant usage, select on sequence public.ai_request_log_id_seq to service_role;

/**
 * Удаление старых строк. Вызывать вручную или повесить на pg_cron:
 *   select cron.schedule(
 *     'ai-request-log-prune', '15 3 * * *',
 *     $$select public.ai_request_log_prune(90)$$
 *   );
 * Минимум 7 дней, максимум 10 лет — чтобы случайный 0 не стёр журнал.
 */
create or replace function public.ai_request_log_prune(p_days integer default 90)
returns integer
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_days integer := least(3650, greatest(7, coalesce(p_days, 90)));
  v_deleted integer;
begin
  delete from public.ai_request_log
   where created_at < now() - make_interval(days => v_days);
  get diagnostics v_deleted = row_count;
  return v_deleted;
end;
$$;

comment on function public.ai_request_log_prune(integer) is
  'Удаляет записи ai_request_log старше p_days (7..3650), возвращает число удалённых.';

revoke all on function public.ai_request_log_prune(integer) from public, anon, authenticated;
grant execute on function public.ai_request_log_prune(integer) to service_role;
