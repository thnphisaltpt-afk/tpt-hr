import "dotenv/config";
import { prisma } from "../src/lib/db";
import { syncNotifications } from "../src/services/notification";

/**
 * Recompute notifications outside of page loads (e.g. Windows Task Scheduler / cron every 5–15 minutes),
 * so time-based alerts such as "due soon" and "overdue" appear even when nobody is browsing.
 */
syncNotifications({ force: true })
  .then((r) => console.log(`notifications: +${r.created} new, ${r.reopened} reopened, ${r.resolved} resolved`))
  .catch((e) => {
    console.error(e);
    process.exitCode = 1;
  })
  .finally(() => prisma.$disconnect());
