-- user-media стал публичным endpoint'ом по x-device-key. Одного лимита на
-- устройство мало: device_key генерируется в localStorage, поэтому без
-- дополнительных границ новый ключ давал бы ещё 300 МБ в сутки. Добавляем IP
-- строки и индексы для дневных лимитов по IP и по всему проекту.
--
-- Колонка nullable: старые строки и загрузки через admin-api остаются
-- валидными. RLS/grants не меняются — user_files по-прежнему доступна только
-- service_role.

alter table public.user_files
  add column if not exists ip text;

create index if not exists user_files_ip_created_ix
  on public.user_files (ip, created_at desc);

-- Глобальный дневной счётчик не должен сканировать всю таблицу.
create index if not exists user_files_created_ix
  on public.user_files (created_at desc);

comment on column public.user_files.ip is
  'IP загрузчика для дневных лимитов user-media; null у старых строк.';
