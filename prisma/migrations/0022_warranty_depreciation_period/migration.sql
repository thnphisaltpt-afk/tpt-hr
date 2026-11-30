-- v1.35: warranty reminders, equipment depreciation, monthly period close.
ALTER TYPE "NotificationType" ADD VALUE IF NOT EXISTS 'EQUIPMENT_WARRANTY_DUE';

-- Straight-line depreciation of equipment: useful life per category (years); empty = not depreciated.
ALTER TABLE "equipment_categories" ADD COLUMN IF NOT EXISTS "useful_life_years" INTEGER;

-- Period close: last day of the latest closed month; nothing dated on or before it may be added, changed or removed.
ALTER TABLE "company_settings" ADD COLUMN IF NOT EXISTS "closed_through" DATE;
