-- Сводка фактического расхода AI за день и неделю.
--
-- Зачем: админке нужны не только вызовы (`ai_usage`), но и деньги
-- (`ai_request_log.cost_rub`). Считать суммы на клиенте нельзя: PostgREST
-- режет выборку, и на больших объёмах расход тихо занижался бы.
--
-- Функция возвращает один объект: итог дня, разбивку по моделям (сжатие
-- памяти попадает как kind = 'compact') и расход по дням недели. Промптов и
-- пользовательских текстов здесь нет — только числа.

begin;

create or replace function public.ai_spend_stats(p_day date, p_since date)
returns jsonb
language sql
stable
security definer
set search_path = public
as $$
  with rows as (
    select day, kind, model_api_id, charged_y, cost_rub
      from public.ai_request_log
     where day >= least(p_since, p_day)
       and day <= p_day
  )
  select jsonb_build_object(
    'dayCostRub', coalesce((select sum(cost_rub) from rows where day = p_day), 0),
    'dayChargedY', coalesce((select sum(charged_y) from rows where day = p_day), 0),
    'dayRequests', (select count(*) from rows where day = p_day),
    'byModel', coalesce((
      select jsonb_agg(
        jsonb_build_object(
          'kind', m.kind,
          'model', m.model_api_id,
          'requests', m.requests,
          'costRub', coalesce(m.cost_rub, 0),
          'chargedY', coalesce(m.charged_y, 0)
        )
        order by m.cost_rub desc
      )
        from (
          select kind,
                 model_api_id,
                 count(*) as requests,
                 sum(cost_rub) as cost_rub,
                 sum(charged_y) as charged_y
            from rows
           where day = p_day
           group by kind, model_api_id
        ) m
    ), '[]'::jsonb),
    'byDay', coalesce((
      select jsonb_agg(jsonb_build_object('day', d.day, 'costRub', coalesce(d.cost_rub, 0)) order by d.day)
        from (
          select day, sum(cost_rub) as cost_rub
            from rows
           group by day
        ) d
    ), '[]'::jsonb)
  );
$$;

comment on function public.ai_spend_stats(date, date) is
  'Фактический расход AI в рублях за день и неделю из ai_request_log: итог, модели, дни.';

revoke all on function public.ai_spend_stats(date, date) from public, anon, authenticated;
grant execute on function public.ai_spend_stats(date, date) to service_role;

commit;
