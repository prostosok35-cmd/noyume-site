-- Фон-проверка моделей провайдера: раз в 3 часа дёргаем ai-health edge
-- function. pg_cron + pg_net в hosted Supabase обычно уже включены;
-- если нет — включите в Dashboard → Database → Extensions.

create extension if not exists pg_cron;
create extension if not exists pg_net;

-- Ключ провайдера НИКОГДА не попадает в крон: edge function сама читает
-- его из Secrets. Авторизация не нужна — функция не мутирует ничего,
-- кроме health-колонок, и защищена от накрутки проверкой только active-моделей.
select cron.schedule(
  'ai-health-every-3h',
  '0 */3 * * *',
  $$
  select net.http_post(
    url := 'https://mglifhhiemuvbiwjjkdj.supabase.co/functions/v1/ai-health',
    headers := jsonb_build_object('Content-Type', 'application/json'),
    body := '{}'::jsonb
  );
  $$
);
