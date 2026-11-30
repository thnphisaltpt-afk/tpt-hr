-- Database-level guards that Prisma's schema language cannot express.
-- Applied by `npm run db:constraints` (idempotent).

-- Money and quantities are never negative.
ALTER TABLE employees DROP CONSTRAINT IF EXISTS employees_pay_nonneg;
ALTER TABLE employees ADD CONSTRAINT employees_pay_nonneg CHECK (pay_rate >= 0 AND allowance >= 0 AND diligence >= 0);
ALTER TABLE advances DROP CONSTRAINT IF EXISTS advances_amount_pos;
ALTER TABLE advances ADD CONSTRAINT advances_amount_pos CHECK (amount > 0);
ALTER TABLE leave_records DROP CONSTRAINT IF EXISTS leave_records_range;
ALTER TABLE leave_records ADD CONSTRAINT leave_records_range CHECK (to_date >= from_date AND days > 0);
ALTER TABLE ot_requests DROP CONSTRAINT IF EXISTS ot_requests_hours_pos;
ALTER TABLE ot_requests ADD CONSTRAINT ot_requests_hours_pos CHECK (hours > 0);

-- Times are wall-clock "HH:MM".
ALTER TABLE time_logs DROP CONSTRAINT IF EXISTS time_logs_time_fmt;
ALTER TABLE time_logs ADD CONSTRAINT time_logs_time_fmt CHECK (time ~ '^([01][0-9]|2[0-3]):[0-5][0-9]$');

-- The audit trail is append-only, even for someone with direct SQL access through the app's role.
CREATE OR REPLACE FUNCTION em_forbid_change() RETURNS trigger AS $$ BEGIN RAISE EXCEPTION 'table % is append-only', TG_TABLE_NAME; END $$ LANGUAGE plpgsql;
DROP TRIGGER IF EXISTS audit_logs_append_only ON audit_logs;
CREATE TRIGGER audit_logs_append_only BEFORE UPDATE OR DELETE ON audit_logs FOR EACH ROW EXECUTE FUNCTION em_forbid_change();
