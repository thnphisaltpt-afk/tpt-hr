-- Repair-job sheets: days marked holiday / workday by hand (old J.hd), who last saved.
ALTER TABLE "job_wage_sheets" ADD COLUMN "day_overrides" JSONB NOT NULL DEFAULT '{}';
ALTER TABLE "job_wage_sheets" ADD COLUMN "updated_by_id" TEXT;
