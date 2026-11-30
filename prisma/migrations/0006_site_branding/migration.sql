-- Website name and logo (Settings -> Company): sidebar, login page, browser tab title and icon.
ALTER TABLE "company_settings"
  ADD COLUMN "site_name" TEXT,
  ADD COLUMN "site_logo_id" TEXT;
