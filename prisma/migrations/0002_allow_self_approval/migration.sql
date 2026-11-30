-- Single-administrator mode (Settings -> Company)
ALTER TABLE "company_settings" ADD COLUMN "allow_self_approval" BOOLEAN NOT NULL DEFAULT false;
