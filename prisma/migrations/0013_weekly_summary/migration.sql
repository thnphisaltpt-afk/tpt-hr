-- Monday notice that last week's summary is ready. Additive: existing notifications are untouched.
ALTER TYPE "NotificationType" ADD VALUE IF NOT EXISTS 'WEEKLY_SUMMARY';
