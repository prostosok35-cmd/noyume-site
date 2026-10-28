-- Игра-коллекция: миры → персонажи → образы.
--
-- Персонаж здесь — это chat_characters (те же, с кем человек общается в чате),
-- а образ — предмет коллекции, который открывается за очки. Очки начисляет
-- ТОЛЬКО edge-функция game-api: клиент не может записать их напрямую.
--
--   game_looks   — образы: арт, редкость, цена в очках (публичное чтение)
--   game_players — очки и уровень буста по owner_key (device_key)
--   game_unlocks — какие образы уже открыты этим owner_key
--
-- owner_key = device_key из браузера. После входа через Telegram здесь
-- появится user_id — таблицы к этому готовы, менять структуру не придётся.

-- 1. Мир у чат-персонажа: карточка чата и игра показывают одного персонажа.
alter table chat_characters
  add column if not exists world_id uuid references worlds(id) on delete set null;

create index if not exists idx_chat_characters_world
  on chat_characters (world_id, sort_order);

-- 2. Образы.
create table if not exists game_looks (
  id uuid primary key default gen_random_uuid(),
  character_id uuid not null references chat_characters(id) on delete cascade,
  title text not null,
  /** Арт образа; пусто — витрина показывает аватар персонажа. */
  art_url text,
  rarity int not null default 1 check (rarity between 1 and 3),
  /** Цена в очках за тапы. */
  price int not null default 300 check (price >= 0),
  quote text,
  sort_order int not null default 0,
  is_active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists idx_game_looks_character
  on game_looks (character_id, sort_order);

-- 3. Состояние игрока.
create table if not exists game_players (
  owner_key text primary key,
  points int not null default 0 check (points >= 0),
  /** Уровень купленного бустера: 0 — нет, 1..3 — множитель очков. */
  boost_level int not null default 0 check (boost_level between 0 and 3),
  taps int not null default 0,
  updated_at timestamptz not null default now()
);

-- 4. Открытые образы.
create table if not exists game_unlocks (
  owner_key text not null,
  look_id uuid not null references game_looks(id) on delete cascade,
  unlocked_at timestamptz not null default now(),
  primary key (owner_key, look_id)
);

create index if not exists idx_game_unlocks_owner
  on game_unlocks (owner_key);

-- 5. Доступ.
-- Образы — витрина: читать можно анонимно, писать только service_role.
alter table game_looks enable row level security;

drop policy if exists "public_select_active_game_looks" on game_looks;
create policy "public_select_active_game_looks"
  on game_looks for select
  using (is_active = true);

-- Прогресс и коллекция — только через game-api (service_role).
-- Политик нет вовсе плюс явный revoke: anon/authenticated не прочитают
-- чужие очки и не подделают открытые образы даже зная project url.
alter table game_players enable row level security;
alter table game_unlocks enable row level security;

revoke all on game_players from anon, authenticated;
revoke all on game_unlocks from anon, authenticated;
grant all on game_looks to anon, authenticated;
grant all on game_players to service_role;
grant all on game_unlocks to service_role;

-- 6. Сид: персонажи без мира попадают в первый активный мир, чтобы игра была
--    играбельной сразу; каждому персонажу — три образа, если их ещё нет.
--    Арт не выдумываем (art_url = null → витрина берёт аватар персонажа),
--    названия и цены владелец заменит при наполнении контентом.
update chat_characters c
set world_id = (select w.id from worlds w where w.is_active order by w.sort_order limit 1)
where c.world_id is null;

insert into game_looks (character_id, title, price, rarity, sort_order)
select c.id, v.title, v.price, v.rarity, v.idx
from chat_characters c
cross join (
  values
    (1, 'Образ I', 150, 1),
    (2, 'Образ II', 400, 2),
    (3, 'Образ III', 900, 3)
) as v(idx, title, price, rarity)
where not exists (
  select 1 from game_looks l where l.character_id = c.id
);

-- 7. Атомарные операции. Считать очки и списывать цену в edge-функции
--    через read-modify-write нельзя: два тапа подряд теряют начисление, а
--    клиент успевает проскочить между проверкой и записью. Поэтому всё,
--    что меняет числа, живёт в SQL и вызывается только service_role.

/** Начислить очки за тапы. Множитель берётся здесь же из boost_level,
 *  поэтому клиент не может «прислать себе ×5». */
create or replace function game_tap(p_owner text, p_count int)
returns table (points int, boost_level int, multiplier int)
language plpgsql
security definer
set search_path = public
as $$
declare
  lvl int;
  mult int;
  n int := greatest(1, least(25, coalesce(p_count, 1)));
  new_points int;
begin
  insert into game_players (owner_key) values (p_owner)
    on conflict (owner_key) do nothing;

  select gp.boost_level into lvl
    from game_players gp where gp.owner_key = p_owner for update;

  mult := case lvl when 1 then 2 when 2 then 3 when 3 then 5 else 1 end;

  update game_players gp set
    points = gp.points + n * mult,
    taps = gp.taps + n,
    updated_at = now()
  where gp.owner_key = p_owner
  returning gp.points into new_points;

  return query select new_points, coalesce(lvl, 0), mult;
end $$;

/** Купить образ: проверка цены, списание и запись в коллекцию — одной
 *  транзакцией. status: unlocked | already | short | not_found. */
create or replace function game_unlock(p_owner text, p_look uuid)
returns table (status text, points int)
language plpgsql
security definer
set search_path = public
as $$
declare
  price int;
  active boolean;
  left_points int;
begin
  select l.price, l.is_active into price, active
    from game_looks l where l.id = p_look;
  if not found or not active then
    return query select 'not_found'::text, 0;
    return;
  end if;

  insert into game_players (owner_key) values (p_owner)
    on conflict (owner_key) do nothing;

  if exists (select 1 from game_unlocks u
             where u.owner_key = p_owner and u.look_id = p_look) then
    select gp.points into left_points from game_players gp where gp.owner_key = p_owner;
    return query select 'already'::text, coalesce(left_points, 0);
    return;
  end if;

  update game_players gp set
    points = gp.points - price,
    updated_at = now()
  where gp.owner_key = p_owner and gp.points >= price
  returning gp.points into left_points;

  if left_points is null then
    select gp.points into left_points from game_players gp where gp.owner_key = p_owner;
    return query select 'short'::text, coalesce(left_points, 0);
    return;
  end if;

  insert into game_unlocks (owner_key, look_id) values (p_owner, p_look);
  return query select 'unlocked'::text, left_points;
end $$;

/** Купить бустер: уровни строго по порядку, множитель фиксирован в SQL. */
create or replace function game_boost(p_owner text, p_level int)
returns table (boost_level int, multiplier int)
language plpgsql
security definer
set search_path = public
as $$
declare
  cur int;
  new_level int;
  mult int;
begin
  insert into game_players (owner_key) values (p_owner)
    on conflict (owner_key) do nothing;

  select gp.boost_level into cur
    from game_players gp where gp.owner_key = p_owner for update;

  if coalesce(cur, 0) <> coalesce(p_level, 0) - 1 or coalesce(p_level, 0) not between 1 and 3 then
    return query select coalesce(cur, 0), (case cur when 1 then 2 when 2 then 3 when 3 then 5 else 1 end);
    return;
  end if;

  update game_players gp set boost_level = p_level, updated_at = now()
  where gp.owner_key = p_owner
  returning gp.boost_level into new_level;

  mult := case new_level when 1 then 2 when 2 then 3 when 3 then 5 else 1 end;
  return query select new_level, mult;
end $$;

revoke all on function game_tap(text, int) from anon, authenticated;
revoke all on function game_unlock(text, uuid) from anon, authenticated;
revoke all on function game_boost(text, int) from anon, authenticated;

-- 8. updated_at у образов — как у остальных таблиц каталога.
drop trigger if exists trg_game_looks_updated_at on game_looks;
create trigger trg_game_looks_updated_at
  before update on game_looks
  for each row execute function update_updated_at_column();
