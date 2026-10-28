-- Ежедневная очистка просроченных временных файлов пользователей:
-- строки user_files с expired_at < now() помечаем и стираем их объекты
-- из приватного бакета user-uploads.
--
-- Из Storage объекты удаляет SQL напрямую через storage-таблицы нельзя:
-- соединяемся через pg_net на edge-функцию user-media-cleanup, которая
-- с service_role удаляет объекты бакета. Авторизация не нужна — функция
-- читает просроченные пути из user_files сама.

create extension if not exists pg_cron;
create extension if not exists pg_net;

select cron.schedule(
  'user-files-cleanup-daily',
  '17 5 * * *',
  $$
  select net.http_post(
    url := 'https://mglifhhiemuvbiwjjkdj.supabase.co/functions/v1/user-media-cleanup',
    headers := jsonb_build_object('Content-Type', 'application/json'),
    body := '{}'::jsonb
  );
  $$
);
