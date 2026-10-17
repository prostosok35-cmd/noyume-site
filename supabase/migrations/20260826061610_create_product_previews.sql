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
