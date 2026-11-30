-- Warning letters: refusal to sign with a witness, and suspension (level 3) as the old app recorded them.
ALTER TYPE "WarningStatus" ADD VALUE 'REFUSED';
ALTER TABLE "warning_letters" ADD COLUMN "witness" TEXT;
ALTER TABLE "warning_letters" ADD COLUMN "suspend_days" INTEGER;
ALTER TABLE "warning_letters" ADD COLUMN "suspend_from" DATE;
ALTER TABLE "warning_letters" ADD COLUMN "suspend_to" DATE;
ALTER TABLE "warning_letters" ADD COLUMN "alert_key" TEXT;
ALTER TYPE "NotificationType" ADD VALUE 'WARNING_UNSIGNED';
