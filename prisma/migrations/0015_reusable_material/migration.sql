-- Reusable twin materials: leftovers returned as reusable are stocked on a twin, apart from new consumables. Additive.
ALTER TABLE "materials" ADD COLUMN IF NOT EXISTS "reuse_of_id" TEXT;
CREATE UNIQUE INDEX IF NOT EXISTS "materials_reuse_of_id_key" ON "materials"("reuse_of_id");
ALTER TABLE "materials" ADD CONSTRAINT "materials_reuse_of_id_fkey" FOREIGN KEY ("reuse_of_id") REFERENCES "materials"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
