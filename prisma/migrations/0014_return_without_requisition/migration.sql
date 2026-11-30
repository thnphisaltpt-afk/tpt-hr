-- Material returns may be made without a requisition (any material). Additive: existing rows keep their links.
ALTER TABLE "returns" ALTER COLUMN "requisition_id" DROP NOT NULL;
ALTER TABLE "return_items" ALTER COLUMN "requisition_item_id" DROP NOT NULL;
ALTER TABLE "return_items" ALTER COLUMN "issued_qty" DROP NOT NULL;
