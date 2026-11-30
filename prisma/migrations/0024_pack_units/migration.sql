-- v1.37: pack units (หน่วยบรรจุ). Stock is always counted in the material's own unit; a pack unit says how many of
-- those one pack holds (1 โหล = 12 คู่, 1 กล่อง = 100 คู่) so orders, requests and counts can be entered in packs.
CREATE TABLE IF NOT EXISTS "material_pack_units" (
  "id"          TEXT PRIMARY KEY,
  "material_id" TEXT NOT NULL REFERENCES "materials"("id") ON DELETE CASCADE,
  "name"        TEXT NOT NULL,
  "factor"      DECIMAL(14,3) NOT NULL CHECK ("factor" > 0),
  "created_at"  TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX IF NOT EXISTS "material_pack_units_material_id_name_key" ON "material_pack_units"("material_id", "name");

-- A purchase-order line ordered in a pack: base units per ordered unit (1 = ordered in the material's own unit).
ALTER TABLE "purchase_order_items" ADD COLUMN IF NOT EXISTS "unit_factor" DECIMAL(14,3) NOT NULL DEFAULT 1;
