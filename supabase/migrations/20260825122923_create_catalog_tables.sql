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
