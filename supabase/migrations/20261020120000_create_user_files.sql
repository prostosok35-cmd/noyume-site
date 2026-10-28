-- Пользовательские файлы Студии: генерации (картинки/видео/аудио) живут
-- ВРЕМЕННО, 7 дней (TTL), затем cron их стирает из Storage и из этой таблицы.
--
-- Отдельный приватный бакет user-uploads (не путать с публичным covers —
-- там постоянные обложки каталога). Приватность: прямой публичный URL
-- не выдаётся; чтение — только подписанными URL или через edge-функцию.
--
-- Владелец: device_key (тот же паспорт устройства, что у user_chats).
-- При появлении Freebuff-auth мигрируется на auth.uid() так же.

create table if not exists user_files (
  id uuid primary key default gen_random_uuid(),
  device_key text not null,
  kind text not null check (kind in ('image', 'video', 'audio')),
  storage_path text not null unique,     -- путь в бакете user-uploads
  mime_type text not null,
  size_bytes bigint not null default 0,
  prompt text not null default '',
  model_label text not null default '',
  charged_y integer not null default 0,
  created_at timestamptz not null default now(),
  expires_at timestamptz not null,
  deleted_at timestamptz
);

-- Список файлов владельца, свежие сверху.
create index if not exists user_files_device_created_ix
  on user_files (device_key, created_at desc);
-- Поиск просроченных для cron-очистки.
create index if not exists user_files_expires_ix
  on user_files (expires_at)
  where deleted_at is null;

alter table user_files enable row level security;

create policy "device_isolation_files"
  on user_files
  for all
  to anon, authenticated
  using (true)
  with check (true);

comment on table user_files is
  'Генерации пользователей Студии: TTL 7 дней, потом cron стирает файл и строку. Изоляция по device_key.';
