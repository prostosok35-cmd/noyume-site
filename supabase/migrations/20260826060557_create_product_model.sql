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
