-- CreateEnum
CREATE TYPE "VehicleTripStatus" AS ENUM ('OUT', 'RETURNED', 'CANCELLED');

-- CreateTable
CREATE TABLE "vehicles" (
    "id" TEXT NOT NULL,
    "plate_no" TEXT NOT NULL,
    "province" TEXT,
    "brand" TEXT,
    "model" TEXT,
    "color" TEXT,
    "vehicle_type" TEXT,
    "fuel_type" TEXT,
    "year" INTEGER,
    "department_id" TEXT,
    "note" TEXT,
    "is_active" BOOLEAN NOT NULL DEFAULT true,
    "created_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ NOT NULL,
    "created_by_id" TEXT,
    "updated_by_id" TEXT,

    CONSTRAINT "vehicles_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "vehicle_trips" (
    "id" TEXT NOT NULL,
    "doc_no" TEXT NOT NULL,
    "vehicle_id" TEXT NOT NULL,
    "requester_id" TEXT NOT NULL,
    "driver_name" TEXT NOT NULL,
    "purpose" TEXT NOT NULL,
    "destination" TEXT,
    "depart_at" TIMESTAMPTZ NOT NULL,
    "expected_return_at" TIMESTAMPTZ,
    "returned_at" TIMESTAMPTZ,
    "start_mileage" INTEGER,
    "end_mileage" INTEGER,
    "advance_amount" DECIMAL(14,2) NOT NULL DEFAULT 0,
    "advance_used" DECIMAL(14,2),
    "status" "VehicleTripStatus" NOT NULL DEFAULT 'OUT',
    "note" TEXT,
    "cancel_reason" TEXT,
    "created_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ NOT NULL,

    CONSTRAINT "vehicle_trips_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "fuel_records" (
    "id" TEXT NOT NULL,
    "vehicle_id" TEXT NOT NULL,
    "trip_id" TEXT,
    "filled_at" TIMESTAMPTZ NOT NULL,
    "bill_no" TEXT,
    "liters" DECIMAL(12,3) NOT NULL,
    "amount" DECIMAL(14,2) NOT NULL,
    "station" TEXT,
    "mileage" INTEGER,
    "note" TEXT,
    "created_by_id" TEXT NOT NULL,
    "created_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ NOT NULL,

    CONSTRAINT "fuel_records_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "vehicles_plate_no_key" ON "vehicles"("plate_no");

-- CreateIndex
CREATE UNIQUE INDEX "vehicle_trips_doc_no_key" ON "vehicle_trips"("doc_no");

-- CreateIndex
CREATE INDEX "vehicle_trips_vehicle_id_depart_at_idx" ON "vehicle_trips"("vehicle_id", "depart_at");

-- CreateIndex
CREATE INDEX "fuel_records_filled_at_idx" ON "fuel_records"("filled_at");

-- CreateIndex
CREATE INDEX "fuel_records_vehicle_id_idx" ON "fuel_records"("vehicle_id");

-- AddForeignKey
ALTER TABLE "vehicles" ADD CONSTRAINT "vehicles_department_id_fkey" FOREIGN KEY ("department_id") REFERENCES "departments"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "vehicle_trips" ADD CONSTRAINT "vehicle_trips_vehicle_id_fkey" FOREIGN KEY ("vehicle_id") REFERENCES "vehicles"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "fuel_records" ADD CONSTRAINT "fuel_records_vehicle_id_fkey" FOREIGN KEY ("vehicle_id") REFERENCES "vehicles"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "fuel_records" ADD CONSTRAINT "fuel_records_trip_id_fkey" FOREIGN KEY ("trip_id") REFERENCES "vehicle_trips"("id") ON DELETE SET NULL ON UPDATE CASCADE;


-- Sanity checks on money / quantities
ALTER TABLE "vehicle_trips" ADD CONSTRAINT "vehicle_trips_advance_chk" CHECK ("advance_amount" >= 0 AND ("advance_used" IS NULL OR "advance_used" >= 0));
ALTER TABLE "vehicle_trips" ADD CONSTRAINT "vehicle_trips_mileage_chk" CHECK ("end_mileage" IS NULL OR "start_mileage" IS NULL OR "end_mileage" >= "start_mileage");
ALTER TABLE "fuel_records" ADD CONSTRAINT "fuel_records_amount_chk" CHECK ("liters" > 0 AND "amount" >= 0);

-- New permissions, granted like the seed (src/lib/permissions.ts) so existing installations get them too
INSERT INTO "permissions" ("id", "code", "module", "description") VALUES
  (gen_random_uuid()::text, 'vehicle:read', 'vehicle', 'ดูทะเบียนรถยนต์ การเบิกรถ และค่าน้ำมัน'),
  (gen_random_uuid()::text, 'vehicle:use', 'vehicle', 'เบิกรถ คืนรถ และบันทึกบิลน้ำมัน'),
  (gen_random_uuid()::text, 'vehicle:manage', 'vehicle', 'เพิ่ม/แก้ไข/ลบทะเบียนรถยนต์ และจัดการใบเบิกรถของทุกคน')
ON CONFLICT ("code") DO NOTHING;

INSERT INTO "role_permissions" ("role_id", "permission_id")
SELECT r."id", p."id" FROM "roles" r JOIN "permissions" p ON
  (r."code" = 'ADMIN' AND p."code" LIKE 'vehicle:%')
  OR (r."code" IN ('MANAGER', 'ASSET_OFFICER') AND p."code" LIKE 'vehicle:%')
  OR (r."code" IN ('WAREHOUSE', 'PURCHASING', 'TECHNICIAN', 'EMPLOYEE') AND p."code" IN ('vehicle:read', 'vehicle:use'))
  OR (r."code" = 'AUDITOR' AND p."code" = 'vehicle:read')
ON CONFLICT DO NOTHING;
