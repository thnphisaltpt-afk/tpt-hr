-- Vehicle reminders: tax, compulsory insurance (พ.ร.บ.), insurance and the next service (by mileage and/or date).
ALTER TABLE "vehicles" ADD COLUMN IF NOT EXISTS "tax_due_at" DATE;
ALTER TABLE "vehicles" ADD COLUMN IF NOT EXISTS "act_due_at" DATE;
ALTER TABLE "vehicles" ADD COLUMN IF NOT EXISTS "insurance_due_at" DATE;
ALTER TABLE "vehicles" ADD COLUMN IF NOT EXISTS "insurer" TEXT;
ALTER TABLE "vehicles" ADD COLUMN IF NOT EXISTS "service_every_km" INTEGER;
ALTER TABLE "vehicles" ADD COLUMN IF NOT EXISTS "next_service_km" INTEGER;
ALTER TABLE "vehicles" ADD COLUMN IF NOT EXISTS "next_service_at" DATE;
ALTER TABLE "vehicles" ADD COLUMN IF NOT EXISTS "last_service_at" DATE;
ALTER TABLE "vehicles" ADD COLUMN IF NOT EXISTS "last_service_km" INTEGER;

ALTER TYPE "NotificationType" ADD VALUE IF NOT EXISTS 'VEHICLE_DOC_DUE';
ALTER TYPE "NotificationType" ADD VALUE IF NOT EXISTS 'VEHICLE_SERVICE_DUE';
