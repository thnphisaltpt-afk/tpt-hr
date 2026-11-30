-- Repairs linked to the rest of the system. Additive; existing equipment repairs are unchanged.
-- 1) Repair parts can be taken from stock (the cost line keeps the material and the ledger row that issued it).
ALTER TABLE "maintenance_costs" ADD COLUMN IF NOT EXISTS "material_id" TEXT;
ALTER TABLE "maintenance_costs" ADD COLUMN IF NOT EXISTS "stock_tx_id" TEXT;
ALTER TABLE "maintenance_costs" ADD CONSTRAINT "maintenance_costs_material_id_fkey" FOREIGN KEY ("material_id") REFERENCES "materials"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
-- 2) A repair is for a piece of equipment OR a vehicle.
ALTER TABLE "maintenance_orders" ALTER COLUMN "equipment_id" DROP NOT NULL;
ALTER TABLE "maintenance_orders" ADD COLUMN IF NOT EXISTS "vehicle_id" TEXT;
ALTER TABLE "maintenance_orders" ADD CONSTRAINT "maintenance_orders_vehicle_id_fkey" FOREIGN KEY ("vehicle_id") REFERENCES "vehicles"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "maintenance_orders" DROP CONSTRAINT IF EXISTS "maintenance_orders_target_one";
ALTER TABLE "maintenance_orders" ADD CONSTRAINT "maintenance_orders_target_one" CHECK (("equipment_id" IS NULL) <> ("vehicle_id" IS NULL));
CREATE INDEX IF NOT EXISTS "maintenance_orders_vehicle_id_idx" ON "maintenance_orders"("vehicle_id");
-- 3) A repair can belong to a job; its cost is counted in the job summary.
ALTER TABLE "maintenance_orders" ADD COLUMN IF NOT EXISTS "job_id" TEXT;
ALTER TABLE "maintenance_orders" ADD CONSTRAINT "maintenance_orders_job_id_fkey" FOREIGN KEY ("job_id") REFERENCES "jobs"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
CREATE INDEX IF NOT EXISTS "maintenance_orders_job_id_idx" ON "maintenance_orders"("job_id");
