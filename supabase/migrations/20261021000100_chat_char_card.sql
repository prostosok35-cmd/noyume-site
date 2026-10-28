-- Карточка чат-персонажа в духе JanitorAI: личность, сценарий,
-- начальные сообщения (первое + альтернативные), примеры диалогов.
-- Плюс настройка «живости»: Непредсказуемость (spontaneity), внутр. состояние
-- (mood): описание текущих эмоций/состояния; chance процент события.
-- Все поля необязательные: старые записи работают как раньше.

alter table chat_characters
  add column if not exists personality text,
  add column if not exists scenario text,
  add column if not exists first_message text,
  add column if not exists alt_greetings jsonb not null default '[]'::jsonb,
  add column if not exists example_dialogue text,
  add column if not exists spontaneity int not null default 25
    check (spontaneity between 0 and 100),
  add column if not exists mood text,
  add column if not exists unexpected_chance int not null default 15
    check (unexpected_chance between 0 and 100);
