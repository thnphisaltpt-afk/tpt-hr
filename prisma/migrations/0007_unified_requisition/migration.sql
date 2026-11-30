-- One document for materials and equipment: a requisition may carry a loan (its equipment part),
-- and bills paid for the job (advance payments, emergency purchases).

-- CreateEnum
CREATE TYPE "RequisitionExpenseKind" AS ENUM ('ADVANCE', 'EMERGENCY');

-- AlterTable
ALTER TABLE "requisitions" ADD COLUMN "loan_id" TEXT;

-- CreateTable
CREATE TABLE "requisition_expenses" (
    "id" TEXT NOT NULL,
    "requisition_id" TEXT NOT NULL,
    "kind" "RequisitionExpenseKind" NOT NULL,
    "paid_at" DATE NOT NULL,
    "bill_no" TEXT,
    "vendor" TEXT,
    "description" TEXT NOT NULL,
    "amount" DECIMAL(14,2) NOT NULL,
    "note" TEXT,
    "created_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "created_by_id" TEXT,
    "updated_at" TIMESTAMPTZ NOT NULL,
    "updated_by_id" TEXT,

    CONSTRAINT "requisition_expenses_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "requisitions_loan_id_key" ON "requisitions"("loan_id");

-- CreateIndex
CREATE INDEX "requisition_expenses_requisition_id_idx" ON "requisition_expenses"("requisition_id");

-- CreateIndex
CREATE INDEX "requisition_expenses_paid_at_idx" ON "requisition_expenses"("paid_at");

-- AddForeignKey
ALTER TABLE "requisitions" ADD CONSTRAINT "requisitions_loan_id_fkey" FOREIGN KEY ("loan_id") REFERENCES "loans"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "requisition_expenses" ADD CONSTRAINT "requisition_expenses_requisition_id_fkey" FOREIGN KEY ("requisition_id") REFERENCES "requisitions"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "requisition_expenses" ADD CONSTRAINT "requisition_expenses_amount_chk" CHECK ("amount" >= 0);

-- Existing loans become requisitions (same document number), so every loan belongs to one document.
-- The same step runs in prisma/sql/constraints.sql (db:setup installs) and in upgradeBackup (old backup files).
INSERT INTO "requisitions" ("id", "doc_no", "requested_at", "requester_id", "department_id", "purpose", "approver_id", "approved_at", "status", "note", "created_at", "created_by_id", "updated_at", "updated_by_id", "loan_id")
SELECT 'rq_' || l."id", l."doc_no", l."created_at", l."borrower_id", l."department_id", l."purpose", l."approver_id", l."approved_at",
  (CASE l."status"::text WHEN 'DRAFT' THEN 'DRAFT' WHEN 'PENDING_APPROVAL' THEN 'PENDING_APPROVAL' WHEN 'APPROVED' THEN 'APPROVED' WHEN 'CANCELLED' THEN 'CANCELLED' ELSE 'ISSUED' END)::"RequisitionStatus",
  l."note", l."created_at", l."created_by_id", l."updated_at", l."updated_by_id", l."id"
FROM "loans" l
WHERE NOT EXISTS (SELECT 1 FROM "requisitions" r WHERE r."loan_id" = l."id")
  AND NOT EXISTS (SELECT 1 FROM "requisitions" r WHERE r."doc_no" = l."doc_no");
