-- Vehicle trips (ใบเบิกรถ) can belong to a job too; their fuel bills count in the job cost.

-- AlterTable
ALTER TABLE "vehicle_trips" ADD COLUMN "job_id" TEXT;

-- CreateIndex
CREATE INDEX "vehicle_trips_job_id_idx" ON "vehicle_trips"("job_id");

-- AddForeignKey
ALTER TABLE "vehicle_trips" ADD CONSTRAINT "vehicle_trips_job_id_fkey" FOREIGN KEY ("job_id") REFERENCES "jobs"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
