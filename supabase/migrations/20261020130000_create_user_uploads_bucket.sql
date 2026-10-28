-- Комментарий к бакету: ON CONFLICT-вставка идемпотентная; комментарий
-- в SQL к бакетам не добавляется (нет такого объекта), Limит описан здесь.
-- Приватный бакет для временных файлов пользователей (генераций Студии).
-- Отличие от covers: НЕ публичный — прямой ссылки нет, читают через
-- edge-функцию user-media, выдающую подписанный URL владельцу device_key.

insert into storage.buckets (id, name, public)
values ('user-uploads', 'user-uploads', false)
on conflict (id) do nothing;
