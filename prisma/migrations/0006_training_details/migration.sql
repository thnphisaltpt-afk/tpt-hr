-- Training records as the old app kept them: format, end date, hours, cost per person, certificate copy.
ALTER TABLE "training_records" ADD COLUMN "legacy_id" BIGINT;
ALTER TABLE "training_records" ADD COLUMN "kind" TEXT;
ALTER TABLE "training_records" ADD COLUMN "to_date" DATE;
ALTER TABLE "training_records" ADD COLUMN "hours" DECIMAL(6,1);
ALTER TABLE "training_records" ADD COLUMN "cost" DECIMAL(12,2);
ALTER TABLE "training_records" ADD COLUMN "certificate_id" TEXT;
ALTER TABLE "training_records" ADD COLUMN "created_by_id" TEXT;
CREATE UNIQUE INDEX "training_records_legacy_id_key" ON "training_records"("legacy_id");
CREATE INDEX "training_records_employee_id_course_idx" ON "training_records"("employee_id", "course");
