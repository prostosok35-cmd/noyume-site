-- Характеристики товара для карточки на сайте.
--
-- Привычная витрина «пак» — это цифровой товар, у которого нет веса и размера,
-- зато есть важные для покупателя свойства: состав, разрешение, формат файлов,
-- число артов, лицензия. Храним их как массив пар label/value, чтобы админка
-- могла добавлять любые строки без новой миграции под каждый тип товара.
--
-- Формат: [{"label":"Формат","value":"PNG"},{"label":"Разрешение","value":"4K"}]
-- Пустой массив — характеристики не заданы, блок на карточке не рисуется.

alter table public.products
  add column if not exists attributes jsonb not null default '[]'::jsonb;

alter table public.products
  drop constraint if exists products_attributes_array;

alter table public.products
  add constraint products_attributes_array
  check (jsonb_typeof(attributes) = 'array');

comment on column public.products.attributes is
  'Характеристики товара: массив {label, value}; показываются в карточке пака.';
