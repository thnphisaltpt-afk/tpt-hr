-- Vehicle depreciation inputs. Additive and nullable: existing vehicles stay as they are until someone fills these in.
ALTER TABLE "vehicles" ADD COLUMN "purchase_price" DECIMAL(14,2);
ALTER TABLE "vehicles" ADD COLUMN "in_service_at" DATE;
ALTER TABLE "vehicles" ADD COLUMN "useful_life_years" INTEGER;
ALTER TABLE "vehicles" ADD COLUMN "salvage_value" DECIMAL(14,2);
ALTER TABLE "vehicles" ADD COLUMN "disposed_at" DATE;
