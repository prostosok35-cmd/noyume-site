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
