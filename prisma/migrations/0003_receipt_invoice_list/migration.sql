-- One goods receipt may cover several delivery notes / tax invoices.
ALTER TABLE "goods_receipts" ADD COLUMN "invoice_nos" TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[];
UPDATE "goods_receipts" SET "invoice_nos" = ARRAY["supplier_invoice_no"] WHERE "supplier_invoice_no" IS NOT NULL AND "supplier_invoice_no" <> '';
ALTER TABLE "goods_receipts" DROP COLUMN "supplier_invoice_no";
