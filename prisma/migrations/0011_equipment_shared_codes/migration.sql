CREATE UNIQUE INDEX IF NOT EXISTS "equipment_code_name_key" ON "equipment"("code", "name");
DROP INDEX IF EXISTS "equipment_code_key";
