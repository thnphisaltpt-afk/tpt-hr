-- Preventive maintenance (บำรุงรักษาตามรอบ): an interval per equipment, the next/last date, and what to do.
ALTER TABLE "equipment" ADD COLUMN IF NOT EXISTS "pm_every_months" INTEGER;
ALTER TABLE "equipment" ADD COLUMN IF NOT EXISTS "next_pm_at" DATE;
ALTER TABLE "equipment" ADD COLUMN IF NOT EXISTS "last_pm_at" DATE;
ALTER TABLE "equipment" ADD COLUMN IF NOT EXISTS "pm_checklist" TEXT;
CREATE INDEX IF NOT EXISTS "equipment_next_pm_at_idx" ON "equipment"("next_pm_at");

-- A work order opened for the scheduled maintenance; closing it moves the equipment's next date on.
ALTER TABLE "maintenance_orders" ADD COLUMN IF NOT EXISTS "is_preventive" BOOLEAN NOT NULL DEFAULT false;

ALTER TYPE "NotificationType" ADD VALUE IF NOT EXISTS 'EQUIPMENT_PM_DUE';
