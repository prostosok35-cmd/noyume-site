-- Сжатая память чата — на сервере, а не только в localStorage.
--
-- Зачем: полная история диалога уже синхронизируется в user_chats, но summary
-- старой части жил только в браузере. После очистки кэша или на другом
-- устройстве персонаж видел последние 80 реплик и забывал всё, что было
-- сжато раньше. Теперь summary и id последней сжатой реплики едут вместе
-- с диалогом и переживают смену браузера.
--
-- Пустые значения — нормальное состояние: память появляется после первого
-- сжатия (24 реплики). Клиент не затирает её пустым payload'ом: поля
-- обновляются только когда реально переданы.

begin;

alter table public.user_chats
  add column if not exists summary text not null default '',
  add column if not exists summary_up_to text not null default '';

comment on column public.user_chats.summary is
  'Сжатая память старой части диалога; пустая строка — сжатия ещё не было.';
comment on column public.user_chats.summary_up_to is
  'id последней реплики, вошедшей в summary; по нему клиент понимает, что сжимать дальше.';

commit;
