-- Database-level guards that Prisma's schema language cannot express.
-- Applied by `npm run db:constraints` (idempotent). For production migrations, copy into a migration
-- created with `prisma migrate dev --create-only`.

ALTER TABLE materials DROP CONSTRAINT IF EXISTS materials_qty_nonneg;
ALTER TABLE materials ADD CONSTRAINT materials_qty_nonneg CHECK (quantity_on_hand >= 0);

ALTER TABLE requisition_items DROP CONSTRAINT IF EXISTS requisition_items_qty_valid;
ALTER TABLE requisition_items ADD CONSTRAINT requisition_items_qty_valid
  CHECK (issued_qty >= 0 AND issued_qty <= COALESCE(approved_qty, 0) AND returned_qty >= 0 AND returned_qty <= issued_qty);

ALTER TABLE purchase_order_items DROP CONSTRAINT IF EXISTS purchase_order_items_received_valid;
ALTER TABLE purchase_order_items ADD CONSTRAINT purchase_order_items_received_valid
  CHECK (received_qty >= 0 AND received_qty <= ordered_qty);

-- One piece of equipment can be out on at most one loan at a time (SRS 9.6, 20.3).
CREATE UNIQUE INDEX IF NOT EXISTS loan_items_one_open_per_equipment ON loan_items (equipment_id) WHERE is_out;

ALTER TABLE requisition_expenses DROP CONSTRAINT IF EXISTS requisition_expenses_amount_chk;
ALTER TABLE requisition_expenses ADD CONSTRAINT requisition_expenses_amount_chk CHECK (amount >= 0);

-- A repair is for a piece of equipment or a vehicle, never both or neither (0016).
ALTER TABLE maintenance_orders DROP CONSTRAINT IF EXISTS maintenance_orders_target_one;
ALTER TABLE maintenance_orders ADD CONSTRAINT maintenance_orders_target_one CHECK ((equipment_id IS NULL) <> (vehicle_id IS NULL));

-- One document for materials and equipment: a loan without a requisition (made before 0007) gets one,
-- with the loan's document number. Idempotent.
INSERT INTO requisitions (id, doc_no, requested_at, requester_id, department_id, purpose, approver_id, approved_at, status, note, created_at, created_by_id, updated_at, updated_by_id, loan_id)
SELECT 'rq_' || l.id, l.doc_no, l.created_at, l.borrower_id, l.department_id, l.purpose, l.approver_id, l.approved_at,
  (CASE l.status::text WHEN 'DRAFT' THEN 'DRAFT' WHEN 'PENDING_APPROVAL' THEN 'PENDING_APPROVAL' WHEN 'APPROVED' THEN 'APPROVED' WHEN 'CANCELLED' THEN 'CANCELLED' ELSE 'ISSUED' END)::"RequisitionStatus",
  l.note, l.created_at, l.created_by_id, l.updated_at, l.updated_by_id, l.id
FROM loans l
WHERE NOT EXISTS (SELECT 1 FROM requisitions r WHERE r.loan_id = l.id)
  AND NOT EXISTS (SELECT 1 FROM requisitions r WHERE r.doc_no = l.doc_no);

-- Ledgers are append-only, even for someone with direct SQL access through the app's role.
CREATE OR REPLACE FUNCTION em_forbid_change() RETURNS trigger AS $$ BEGIN RAISE EXCEPTION 'table % is append-only', TG_TABLE_NAME; END $$ LANGUAGE plpgsql;
DROP TRIGGER IF EXISTS audit_logs_append_only ON audit_logs;
CREATE TRIGGER audit_logs_append_only BEFORE UPDATE OR DELETE ON audit_logs FOR EACH ROW EXECUTE FUNCTION em_forbid_change();
DROP TRIGGER IF EXISTS stock_transactions_append_only ON stock_transactions;
CREATE TRIGGER stock_transactions_append_only BEFORE UPDATE OR DELETE ON stock_transactions FOR EACH ROW EXECUTE FUNCTION em_forbid_change();
