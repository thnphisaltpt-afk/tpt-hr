-- Automatic backups: a second folder each backup file is copied to (off this disk: OneDrive, USB drive, network share).
ALTER TABLE "company_settings" ADD COLUMN IF NOT EXISTS "backup_copy_dir" TEXT;

-- Alert backup managers when no backup has succeeded for a while, or the copy to the second folder failed.
ALTER TYPE "NotificationType" ADD VALUE IF NOT EXISTS 'BACKUP_OVERDUE';
