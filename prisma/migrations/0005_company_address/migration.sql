-- Company address in separate fields (Settings -> Company), so printed headers line up.
-- "address" stays as the composed one-line address for anything that reads it directly.
ALTER TABLE "company_settings"
  ADD COLUMN "address_no" TEXT,
  ADD COLUMN "moo" TEXT,
  ADD COLUMN "road" TEXT,
  ADD COLUMN "subdistrict" TEXT,
  ADD COLUMN "district" TEXT,
  ADD COLUMN "province" TEXT,
  ADD COLUMN "postal_code" TEXT,
  ADD COLUMN "contact_name" TEXT,
  ADD COLUMN "contact_position" TEXT;
