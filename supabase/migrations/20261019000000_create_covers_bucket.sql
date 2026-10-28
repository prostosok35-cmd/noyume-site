-- Бакет для обложек миров/персонажей/паков и аватаров чата.
-- Файлы грузит ТОЛЬКО admin-api на сервере с service_role (RLS ключа
-- у пользователя нет); бакет публичный на чтение, чтобы SmartImage
-- и <img> показывали обложки без подписей.

insert into storage.buckets (id, name, public)
values ('covers', 'covers', true)
on conflict (id) do nothing;

-- Чтение публично; запись — не через эти политики вообще:
-- admin-api пишет своим ключом, политики client-доступа не нужны.
create policy "public read covers"
on storage.objects for select
to anon, authenticated
using (bucket_id = 'covers');
