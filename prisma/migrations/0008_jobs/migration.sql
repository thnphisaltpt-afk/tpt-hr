-- Jobs (งาน): one job groups many requisitions so their costs are summed in one place.

-- CreateEnum
CREATE TYPE "JobStatus" AS ENUM ('OPEN', 'CLOSED');

-- CreateTable
CREATE TABLE "jobs" (
    "id" TEXT NOT NULL,
    "doc_no" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "location" TEXT,
    "customer" TEXT,
    "description" TEXT,
    "start_date" DATE NOT NULL,
    "end_date" DATE,
    "status" "JobStatus" NOT NULL DEFAULT 'OPEN',
    "closed_at" TIMESTAMPTZ,
    "closed_by_id" TEXT,
    "created_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "created_by_id" TEXT,
    "updated_at" TIMESTAMPTZ NOT NULL,
    "updated_by_id" TEXT,

    CONSTRAINT "jobs_pkey" PRIMARY KEY ("id")
);

-- AlterTable
ALTER TABLE "requisitions" ADD COLUMN "job_id" TEXT;

-- CreateIndex
CREATE UNIQUE INDEX "jobs_doc_no_key" ON "jobs"("doc_no");

-- CreateIndex
CREATE INDEX "jobs_status_idx" ON "jobs"("status");

-- CreateIndex
CREATE INDEX "jobs_start_date_idx" ON "jobs"("start_date");

-- CreateIndex
CREATE INDEX "requisitions_job_id_idx" ON "requisitions"("job_id");

-- AddForeignKey
ALTER TABLE "requisitions" ADD CONSTRAINT "requisitions_job_id_fkey" FOREIGN KEY ("job_id") REFERENCES "jobs"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
