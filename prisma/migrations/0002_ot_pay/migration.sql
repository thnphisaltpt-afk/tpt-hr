-- CreateEnum
CREATE TYPE "OtPayMode" AS ENUM ('UNITS', 'MULTIPLIER', 'FIXED');

-- AlterTable
ALTER TABLE "ot_requests" ADD COLUMN     "fixed_amount" DECIMAL(12,2),
ADD COLUMN     "multiplier" DECIMAL(5,2),
ADD COLUMN     "pay_mode" "OtPayMode" NOT NULL DEFAULT 'UNITS',
ADD COLUMN     "rate_per_hour" DECIMAL(10,2);

