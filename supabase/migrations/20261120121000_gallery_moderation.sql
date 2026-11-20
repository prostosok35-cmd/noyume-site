-- Публичная галерея пользовательских генераций с ручной модерацией.
--
-- Пользователь нажимает «Сохранить в галерею»: строка user_files получает
-- gallery_status = 'pending'. Админ в панели видит очередь, одобряет или
-- отклоняет. Только после одобрения файл копируется в публичный бакет, а в
-- строке появляется gallery_url/gallery_path. До одобрения в общую галерею
-- ничего не попадает — мусор и случайные генерации остаются в приватном
-- хранилище и удаляются по TTL.

begin;

alter table public.user_files
  add column if not exists is_adult boolean not null default false,
  add column if not exists gallery_status text not null default 'none',
  add column if not exists gallery_note text,
  add column if not exists gallery_url text,
  add column if not exists gallery_path text,
  add column if not exists gallery_requested_at timestamptz,
  add column if not exists gallery_reviewed_at timestamptz;

-- Статус — только из известного набора. Отдельный constraint, чтобы опечатка
-- в коде не превращала работу в «висящую» запись.
do $$
begin
  if not exists (
    select 1 from pg_constraint
     where conname = 'user_files_gallery_status_check'
       and conrelid = 'public.user_files'::regclass
  ) then
    alter table public.user_files
      add constraint user_files_gallery_status_check
      check (gallery_status in ('none', 'pending', 'approved', 'rejected'));
  end if;
end;
$$;

-- Очередь модерации: быстрый выбор pending/approved по свежести.
create index if not exists user_files_gallery_status_ix
  on public.user_files (gallery_status, gallery_requested_at desc)
  where deleted_at is null;

create index if not exists user_files_gallery_public_ix
  on public.user_files (gallery_status, created_at desc)
  where deleted_at is null and gallery_url is not null;

comment on column public.user_files.gallery_status is
  'none — не просили, pending — ждёт модерации, approved — в публичной галерее, rejected — отклонено.';
comment on column public.user_files.gallery_url is
  'Публичный URL копии в бакете галереи; появляется только после одобрения.';
comment on column public.user_files.gallery_path is
  'Ключ объекта в публичном бакете R2 — нужен для удаления при отзыве/удалении.';
comment on column public.user_files.is_adult is
  '18+ генерация: публичная галерея показывает её только во взрослом режиме.';

commit;
