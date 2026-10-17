/*
# Create Catalog Schema: worlds, characters, packs, pack_images

Creates the core catalog hierarchy: World → Character → Pack → Pack Images.
This migration only creates the database structure (tables, constraints, indexes).
No RLS policies, no Storage, no auth, no admin UI — just the schema.

## 1. New Tables

### worlds
- `id` (uuid, primary key)
- `slug` (text, unique) — URL-friendly identifier (e.g. "genshin-impact")
- `name` (text) — display name
- `description` (text, nullable) — world description
- `cover_url` (text, nullable) — URL to cover image (hosted externally, e.g. Cloudflare R2)
- `sort_order` (integer, default 0) — display ordering
- `is_active` (boolean, default true) — soft-visibility toggle
- `created_at` (timestamptz, default now())
- `updated_at` (timestamptz, default now())

### characters
- `id` (uuid, primary key)
- `world_id` (uuid, foreign key → worlds.id, ON DELETE CASCADE)
- `slug` (text) — unique within a world
- `name` (text) — character display name
- `description` (text, nullable)
- `cover_url` (text, nullable)
- `sort_order` (integer, default 0)
- `is_active` (boolean, default true)
- `created_at` (timestamptz, default now())
- `updated_at` (timestamptz, default now())

### packs
- `id` (uuid, primary key)
- `character_id` (uuid, foreign key → characters.id, ON DELETE CASCADE)
- `pack_number` (integer) — sequential number within a character (1, 2, 3...)
- `title` (text, nullable)
- `description` (text, nullable)
- `cover_url` (text, nullable)
- `price` (integer, not null) — price in rubles
- `is_active` (boolean, default true)
- `sort_order` (integer, default 0)
- `created_at` (timestamptz, default now())
- `updated_at` (timestamptz, default now())

### pack_images
- `id` (uuid, primary key)
- `pack_id` (uuid, foreign key → packs.id, ON DELETE CASCADE)
- `image_number` (integer) — sequential number within a pack
- `preview_url` (text, nullable) — URL to preview/thumbnail image
- `full_url` (text, nullable) — URL to full/4K image
- `is_preview` (boolean, default false) — whether this image is publicly previewable
- `sort_order` (integer, default 0)
- `created_at` (timestamptz, default now())

## 2. Constraints
- `worlds.slug` — UNIQUE
- `characters` — UNIQUE (world_id, slug) — slug unique within a world
- `packs` — UNIQUE (character_id, pack_number) — pack number unique within a character
- `pack_images` — UNIQUE (pack_id, image_number) — image number unique within a pack

## 3. Indexes
- `characters.world_id` — index for world → characters lookups
- `packs.character_id` — index for character → packs lookups
- `pack_images.pack_id` — index for pack → images lookups
- `packs.is_active` — partial index for active packs
- `characters.is_active` — partial index for active characters

## 4. Foreign Keys
- `characters.world_id` → `worlds.id` ON DELETE CASCADE
- `packs.character_id` → `characters.id` ON DELETE CASCADE
- `pack_images.pack_id` → `packs.id` ON DELETE CASCADE

## 5. Security
- No RLS policies created in this migration.
- RLS is NOT enabled yet — tables are accessible only via service role or SQL editor.
- RLS + policies will be added in a future migration when the frontend needs to read this data.

## 6. Notes
- All image URL fields store URLs only — actual image files will be hosted on Cloudflare R2.
- No limit on number of packs per character or images per pack.
- `updated_at` columns use a trigger to auto-update on row modification.
*/

-- =============================================
-- Enable pgcrypto for gen_random_uuid()
-- =============================================
CREATE EXTENSION IF NOT EXISTS pgcrypto;

-- =============================================
-- 1. worlds
-- =============================================
CREATE TABLE IF NOT EXISTS worlds (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  slug text UNIQUE NOT NULL,
  name text NOT NULL,
  description text,
  cover_url text,
  sort_order integer NOT NULL DEFAULT 0,
  is_active boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

-- =============================================
-- 2. characters
-- =============================================
CREATE TABLE IF NOT EXISTS characters (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  world_id uuid NOT NULL REFERENCES worlds(id) ON DELETE CASCADE,
  slug text NOT NULL,
  name text NOT NULL,
  description text,
  cover_url text,
  sort_order integer NOT NULL DEFAULT 0,
  is_active boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (world_id, slug)
);

CREATE INDEX IF NOT EXISTS idx_characters_world_id ON characters(world_id);
CREATE INDEX IF NOT EXISTS idx_characters_active ON characters(is_active) WHERE is_active = true;

-- =============================================
-- 3. packs
-- =============================================
CREATE TABLE IF NOT EXISTS packs (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  character_id uuid NOT NULL REFERENCES characters(id) ON DELETE CASCADE,
  pack_number integer NOT NULL,
  title text,
  description text,
  cover_url text,
  price integer NOT NULL,
  is_active boolean NOT NULL DEFAULT true,
  sort_order integer NOT NULL DEFAULT 0,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (character_id, pack_number)
);

CREATE INDEX IF NOT EXISTS idx_packs_character_id ON packs(character_id);
CREATE INDEX IF NOT EXISTS idx_packs_active ON packs(is_active) WHERE is_active = true;

-- =============================================
-- 4. pack_images
-- =============================================
CREATE TABLE IF NOT EXISTS pack_images (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  pack_id uuid NOT NULL REFERENCES packs(id) ON DELETE CASCADE,
  image_number integer NOT NULL,
  preview_url text,
  full_url text,
  is_preview boolean NOT NULL DEFAULT false,
  sort_order integer NOT NULL DEFAULT 0,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (pack_id, image_number)
);

CREATE INDEX IF NOT EXISTS idx_pack_images_pack_id ON pack_images(pack_id);

-- =============================================
-- 5. updated_at trigger function
-- =============================================
CREATE OR REPLACE FUNCTION update_updated_at_column()
RETURNS TRIGGER AS $$
BEGIN
  NEW.updated_at = now();
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

-- =============================================
-- 6. Triggers for updated_at
-- =============================================
DROP TRIGGER IF EXISTS trg_worlds_updated_at ON worlds;
CREATE TRIGGER trg_worlds_updated_at
  BEFORE UPDATE ON worlds
  FOR EACH ROW EXECUTE FUNCTION update_updated_at_column();

DROP TRIGGER IF EXISTS trg_characters_updated_at ON characters;
CREATE TRIGGER trg_characters_updated_at
  BEFORE UPDATE ON characters
  FOR EACH ROW EXECUTE FUNCTION update_updated_at_column();

DROP TRIGGER IF EXISTS trg_packs_updated_at ON packs;
CREATE TRIGGER trg_packs_updated_at
  BEFORE UPDATE ON packs
  FOR EACH ROW EXECUTE FUNCTION update_updated_at_column();
/*
# Enable RLS with Public Read-Only Policies

Enables Row Level Security on all four catalog tables and creates
public SELECT-only policies. No INSERT/UPDATE/DELETE policies are created —
visitors can browse the catalog but cannot modify any data.

## 1. RLS Enabled
- `worlds` — RLS enabled
- `characters` — RLS enabled
- `packs` — RLS enabled
- `pack_images` — RLS enabled

## 2. SELECT Policies (public, read-only)

### worlds
- `public_select_active_worlds` — anyone can SELECT where `is_active = true`

### characters
- `public_select_active_characters` — anyone can SELECT where `is_active = true`
  AND the parent world `is_active = true`

### packs
- `public_select_active_packs` — anyone can SELECT where `is_active = true`
  AND the parent character `is_active = true`
  AND the parent world `is_active = true`

### pack_images
- `public_select_active_pack_images` — anyone can SELECT images where the
  parent pack `is_active = true` AND parent character `is_active = true`
  AND parent world `is_active = true`

## 3. No Write Policies
- No INSERT, UPDATE, or DELETE policies for anon or authenticated roles.
- Only service role (server-side) can write data.

## 4. Security
- Tables are locked down after RLS enablement.
- Only the SELECT policies above grant access; all writes are denied by default.
*/

-- =============================================
-- Enable RLS on all tables
-- =============================================
ALTER TABLE worlds ENABLE ROW LEVEL SECURITY;
ALTER TABLE characters ENABLE ROW LEVEL SECURITY;
ALTER TABLE packs ENABLE ROW LEVEL SECURITY;
ALTER TABLE pack_images ENABLE ROW LEVEL SECURITY;

-- =============================================
-- worlds: public SELECT for active worlds
-- =============================================
DROP POLICY IF EXISTS "public_select_active_worlds" ON worlds;
CREATE POLICY "public_select_active_worlds"
  ON worlds FOR SELECT
  TO anon, authenticated
  USING (is_active = true);

-- =============================================
-- characters: public SELECT for active characters in active worlds
-- =============================================
DROP POLICY IF EXISTS "public_select_active_characters" ON characters;
CREATE POLICY "public_select_active_characters"
  ON characters FOR SELECT
  TO anon, authenticated
  USING (
    is_active = true
    AND EXISTS (
      SELECT 1 FROM worlds w
      WHERE w.id = characters.world_id
      AND w.is_active = true
    )
  );

-- =============================================
-- packs: public SELECT for active packs in active characters in active worlds
-- =============================================
DROP POLICY IF EXISTS "public_select_active_packs" ON packs;
CREATE POLICY "public_select_active_packs"
  ON packs FOR SELECT
  TO anon, authenticated
  USING (
    is_active = true
    AND EXISTS (
      SELECT 1 FROM characters c
      WHERE c.id = packs.character_id
      AND c.is_active = true
      AND EXISTS (
        SELECT 1 FROM worlds w
        WHERE w.id = c.world_id
        AND w.is_active = true
      )
    )
  );

-- =============================================
-- pack_images: public SELECT for images of active packs in active characters in active worlds
-- =============================================
DROP POLICY IF EXISTS "public_select_active_pack_images" ON pack_images;
CREATE POLICY "public_select_active_pack_images"
  ON pack_images FOR SELECT
  TO anon, authenticated
  USING (
    EXISTS (
      SELECT 1 FROM packs p
      WHERE p.id = pack_images.pack_id
      AND p.is_active = true
      AND EXISTS (
        SELECT 1 FROM characters c
        WHERE c.id = p.character_id
        AND c.is_active = true
        AND EXISTS (
          SELECT 1 FROM worlds w
          WHERE w.id = c.world_id
          AND w.is_active = true
        )
      )
    )
  );
/*
# Create Universal Product Model: images, products, product_images, product_includes

Adds a new product-centric data model alongside the existing packs/pack_images tables.
The existing packs and pack_images tables are NOT modified or deleted.

## 1. New Tables

### images
- `id` (uuid, primary key)
- `character_id` (uuid, NOT NULL, FK → characters.id ON DELETE CASCADE)
- `stock_url` (text, nullable) — URL to stock-quality file (future Cloudflare R2)
- `full_url` (text, nullable) — URL to 4K full-quality file (future Cloudflare R2)
- `sort_order` (integer, default 0)
- `created_at` (timestamptz, default now())
- `updated_at` (timestamptz, default now())
One image belongs to one character. No limit on images per character.

### products
- `id` (uuid, primary key)
- `character_id` (uuid, NOT NULL, FK → characters.id ON DELETE CASCADE)
- `name` (text, NOT NULL) — editable product name (e.g. "Stock Collection", "Nova", "Full Collection")
- `description` (text, nullable)
- `cover_url` (text, nullable)
- `price` (numeric(10,2), NOT NULL) — price in the given currency
- `currency` (text, NOT NULL, default 'RUB')
- `delivery_quality` (text, NOT NULL, default 'stock') — 'stock' = deliver stock_url, '4k' = deliver full_url
- `is_collection` (boolean, NOT NULL, default false) — false = contains images directly; true = contains other products
- `is_active` (boolean, NOT NULL, default false)
- `sort_order` (integer, default 0)
- `created_at` (timestamptz, default now())
- `updated_at` (timestamptz, default now())
No limit on products per character. No assumption about image count per product.

### product_images
- `product_id` (uuid, NOT NULL, FK → products.id ON DELETE CASCADE)
- `image_id` (uuid, NOT NULL, FK → images.id ON DELETE CASCADE)
- `sort_order` (integer, default 0)
- PRIMARY KEY (product_id, image_id)
Junction table: which images a buyer gets when purchasing a regular (non-collection) product.

### product_includes
- `parent_product_id` (uuid, NOT NULL, FK → products.id ON DELETE CASCADE)
- `included_product_id` (uuid, NOT NULL, FK → products.id ON DELETE CASCADE)
- `sort_order` (integer, default 0)
- PRIMARY KEY (parent_product_id, included_product_id)
- CHECK constraint: parent_product_id != included_product_id (no self-inclusion)
Junction table: which products a collection product includes.
Full Collection does NOT directly contain images — it includes other products,
and the system resolves images through those included products.

## 2. Foreign Keys
- `images.character_id` → `characters.id` ON DELETE CASCADE
- `products.character_id` → `characters.id` ON DELETE CASCADE
- `product_images.product_id` → `products.id` ON DELETE CASCADE
- `product_images.image_id` → `images.id` ON DELETE CASCADE
- `product_includes.parent_product_id` → `products.id` ON DELETE CASCADE
- `product_includes.included_product_id` → `products.id` ON DELETE CASCADE

## 3. Constraints
- `product_includes` — CHECK (parent_product_id != included_product_id)
- `product_images` — composite PRIMARY KEY (product_id, image_id)
- `product_includes` — composite PRIMARY KEY (parent_product_id, included_product_id)

## 4. Indexes
- `idx_images_character_id` on images(character_id)
- `idx_products_character_id` on products(character_id)
- `idx_product_images_image_id` on product_images(image_id)
- `idx_product_includes_parent` on product_includes(parent_product_id)
- `idx_product_includes_included` on product_includes(included_product_id)

## 5. RLS
- RLS enabled on all four new tables.
- Public SELECT-only policies created, matching the existing pattern:
  - images: readable when parent character is active AND parent world is active
  - products: readable when is_active = true AND parent character is active AND parent world is active
  - product_images: readable when parent product is active (and its chain is active)
  - product_includes: readable when parent product is active (and its chain is active)
- No INSERT/UPDATE/DELETE policies — write access is denied for anon/authenticated.

## 6. Notes
- Existing packs and pack_images tables are untouched.
- No frontend code changes.
- No Storage/R2, no auth, no admin, no payment integration.
- updated_at triggers added for images and products.
*/

-- =============================================
-- 1. images
-- =============================================
CREATE TABLE IF NOT EXISTS images (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  character_id uuid NOT NULL REFERENCES characters(id) ON DELETE CASCADE,
  stock_url text,
  full_url text,
  sort_order integer NOT NULL DEFAULT 0,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_images_character_id ON images(character_id);

-- =============================================
-- 2. products
-- =============================================
CREATE TABLE IF NOT EXISTS products (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  character_id uuid NOT NULL REFERENCES characters(id) ON DELETE CASCADE,
  name text NOT NULL,
  description text,
  cover_url text,
  price numeric(10,2) NOT NULL,
  currency text NOT NULL DEFAULT 'RUB',
  delivery_quality text NOT NULL DEFAULT 'stock',
  is_collection boolean NOT NULL DEFAULT false,
  is_active boolean NOT NULL DEFAULT false,
  sort_order integer NOT NULL DEFAULT 0,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_products_character_id ON products(character_id);

-- =============================================
-- 3. product_images
-- =============================================
CREATE TABLE IF NOT EXISTS product_images (
  product_id uuid NOT NULL REFERENCES products(id) ON DELETE CASCADE,
  image_id uuid NOT NULL REFERENCES images(id) ON DELETE CASCADE,
  sort_order integer NOT NULL DEFAULT 0,
  PRIMARY KEY (product_id, image_id)
);

CREATE INDEX IF NOT EXISTS idx_product_images_image_id ON product_images(image_id);

-- =============================================
-- 4. product_includes
-- =============================================
CREATE TABLE IF NOT EXISTS product_includes (
  parent_product_id uuid NOT NULL REFERENCES products(id) ON DELETE CASCADE,
  included_product_id uuid NOT NULL REFERENCES products(id) ON DELETE CASCADE,
  sort_order integer NOT NULL DEFAULT 0,
  PRIMARY KEY (parent_product_id, included_product_id),
  CHECK (parent_product_id != included_product_id)
);

CREATE INDEX IF NOT EXISTS idx_product_includes_parent ON product_includes(parent_product_id);
CREATE INDEX IF NOT EXISTS idx_product_includes_included ON product_includes(included_product_id);

-- =============================================
-- 5. updated_at triggers (reuse existing function)
-- =============================================
DROP TRIGGER IF EXISTS trg_images_updated_at ON images;
CREATE TRIGGER trg_images_updated_at
  BEFORE UPDATE ON images
  FOR EACH ROW EXECUTE FUNCTION update_updated_at_column();

DROP TRIGGER IF EXISTS trg_products_updated_at ON products;
CREATE TRIGGER trg_products_updated_at
  BEFORE UPDATE ON products
  FOR EACH ROW EXECUTE FUNCTION update_updated_at_column();

-- =============================================
-- 6. Enable RLS on all new tables
-- =============================================
ALTER TABLE images ENABLE ROW LEVEL SECURITY;
ALTER TABLE products ENABLE ROW LEVEL SECURITY;
ALTER TABLE product_images ENABLE ROW LEVEL SECURITY;
ALTER TABLE product_includes ENABLE ROW LEVEL SECURITY;

-- =============================================
-- 7. Public SELECT-only policies
-- =============================================

-- images: readable when parent character is active AND parent world is active
DROP POLICY IF EXISTS "public_select_active_images" ON images;
CREATE POLICY "public_select_active_images"
  ON images FOR SELECT
  TO anon, authenticated
  USING (
    EXISTS (
      SELECT 1 FROM characters c
      WHERE c.id = images.character_id
      AND c.is_active = true
      AND EXISTS (
        SELECT 1 FROM worlds w
        WHERE w.id = c.world_id
        AND w.is_active = true
      )
    )
  );

-- products: readable when is_active = true AND parent character active AND parent world active
DROP POLICY IF EXISTS "public_select_active_products" ON products;
CREATE POLICY "public_select_active_products"
  ON products FOR SELECT
  TO anon, authenticated
  USING (
    is_active = true
    AND EXISTS (
      SELECT 1 FROM characters c
      WHERE c.id = products.character_id
      AND c.is_active = true
      AND EXISTS (
        SELECT 1 FROM worlds w
        WHERE w.id = c.world_id
        AND w.is_active = true
      )
    )
  );

-- product_images: readable when parent product is active (and its chain is active)
DROP POLICY IF EXISTS "public_select_active_product_images" ON product_images;
CREATE POLICY "public_select_active_product_images"
  ON product_images FOR SELECT
  TO anon, authenticated
  USING (
    EXISTS (
      SELECT 1 FROM products p
      WHERE p.id = product_images.product_id
      AND p.is_active = true
      AND EXISTS (
        SELECT 1 FROM characters c
        WHERE c.id = p.character_id
        AND c.is_active = true
        AND EXISTS (
          SELECT 1 FROM worlds w
          WHERE w.id = c.world_id
          AND w.is_active = true
        )
      )
    )
  );

-- product_includes: readable when parent product is active (and its chain is active)
DROP POLICY IF EXISTS "public_select_active_product_includes" ON product_includes;
CREATE POLICY "public_select_active_product_includes"
  ON product_includes FOR SELECT
  TO anon, authenticated
  USING (
    EXISTS (
      SELECT 1 FROM products p
      WHERE p.id = product_includes.parent_product_id
      AND p.is_active = true
      AND EXISTS (
        SELECT 1 FROM characters c
        WHERE c.id = p.character_id
        AND c.is_active = true
        AND EXISTS (
          SELECT 1 FROM worlds w
          WHERE w.id = c.world_id
          AND w.is_active = true
        )
      )
    )
  );
/*
# Create product_previews table

Adds a junction table linking products to images for preview purposes.
Preview images are shown on the public site for free; delivery images are
only revealed after purchase. This separation lets the admin control which
images appear as public previews per product.

## 1. New Table

### product_previews
- `product_id` (uuid, NOT NULL, FK → products.id ON DELETE CASCADE)
- `image_id` (uuid, NOT NULL, FK → images.id ON DELETE CASCADE)
- `sort_order` (integer, default 0)
- PRIMARY KEY (product_id, image_id)

## 2. Indexes
- `idx_product_previews_image_id` on product_previews(image_id)

## 3. RLS
- RLS enabled
- Public SELECT: readable when parent product is active AND parent character
  is active AND parent world is active (same chain as other tables)
- No INSERT/UPDATE/DELETE policies — write access via edge function only

## 4. Notes
- One image can be a preview for multiple products.
- No limit on previews per product.
*/

CREATE TABLE IF NOT EXISTS product_previews (
  product_id uuid NOT NULL REFERENCES products(id) ON DELETE CASCADE,
  image_id uuid NOT NULL REFERENCES images(id) ON DELETE CASCADE,
  sort_order integer NOT NULL DEFAULT 0,
  PRIMARY KEY (product_id, image_id)
);

CREATE INDEX IF NOT EXISTS idx_product_previews_image_id ON product_previews(image_id);

ALTER TABLE product_previews ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "public_select_active_product_previews" ON product_previews;
CREATE POLICY "public_select_active_product_previews"
  ON product_previews FOR SELECT
  TO anon, authenticated
  USING (
    EXISTS (
      SELECT 1 FROM products p
      WHERE p.id = product_previews.product_id
      AND p.is_active = true
      AND EXISTS (
        SELECT 1 FROM characters c
        WHERE c.id = p.character_id
        AND c.is_active = true
        AND EXISTS (
          SELECT 1 FROM worlds w
          WHERE w.id = c.world_id
          AND w.is_active = true
        )
      )
    )
  );
-- Настройки AI-прокси (single-row): системный промпт-персона и белый список
-- моделей, которые админ разрешает пользователям чата.
-- Ключ провайдера НИКОГДА не живёт в этой таблице — только в Secrets
-- edge-function (AI_API_KEY), чтобы ни клиент, ни дамп БД его не утекли.

create table if not exists ai_settings (
  id boolean primary key default true check (id),
  system_prompt text not null default '',
  allowed_models text[] not null default '{}',
  updated_at timestamptz not null default now()
);

-- Единственная строка настроек
insert into ai_settings (id) values (true) on conflict (id) do nothing;

alter table ai_settings enable row level security;

-- Чтение публично (там нет секретов); используется edge-function и UI-белый
-- список моделей. Реализован аналог public_select_* политики каталога.
drop policy if exists "public_select_ai_settings" on ai_settings;
create policy "public_select_ai_settings"
  on ai_settings for select
  using (true);

-- Запись — только service_role (edge-function под админ-паролем),
-- никаких политик INSERT/UPDATE/DELETE для anon/authenticated.

-- updated_at автотач при обновлении строки (функция создана в
-- 20260825122923_create_catalog_tables.sql)
drop trigger if exists trg_ai_settings_updated_at on ai_settings;
create trigger trg_ai_settings_updated_at
  before update on ai_settings
  for each row execute function update_updated_at_column();
-- Ростер чат-персонажей. Публично видны только имя/tagline/аватар/категория —
-- персона (system_prompt) тоже в таблице, но страницы чата читают промпт
-- ТОЛЬКО через ai-proxy на сервере; клиент шлёт characterId, а не промпт.
-- 18+ карточки в чате заперты до включения взрослого режима (модал возраста).

create table if not exists chat_characters (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  tagline text,
  avatar_url text,
  category text not null default 'sfw' check (category in ('sfw', 'adult')),
  description text,
  system_prompt text not null default '',
  sort_order int not null default 0,
  is_active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists idx_chat_characters_sort
  on chat_characters (is_active, sort_order);

alter table chat_characters enable row level security;

drop policy if exists "public_select_active_chat_characters" on chat_characters;
create policy "public_select_active_chat_characters"
  on chat_characters for select
  using (is_active = true);

-- Запись — только service_role (админка через admin-api).

drop trigger if exists trg_chat_characters_updated_at on chat_characters;
create trigger trg_chat_characters_updated_at
  before update on chat_characters
  for each row execute function update_updated_at_column();
