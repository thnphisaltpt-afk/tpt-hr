-- v1.35: the bell counts only what is new since the user last opened การแจ้งเตือน (work still waiting is in
-- "งานวันนี้"). One-time: everything already in the list counts as seen, so the bell starts from zero.
UPDATE "notifications" SET "read_at" = now() WHERE "read_at" IS NULL AND "resolved_at" IS NULL;
