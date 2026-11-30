-- Additive upgrade: existing equipment and notification records are preserved.
ALTER TYPE "NotificationType" ADD VALUE IF NOT EXISTS 'EQUIPMENT_EXPIRED';
