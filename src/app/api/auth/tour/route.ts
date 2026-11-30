import { withApi } from "@/lib/api";
import { prisma } from "@/lib/db";

/** The first-run tour was finished or skipped: do not start it again on any device. */
export const POST = withApi({}, async ({ actor }) => {
  await prisma.user.update({ where: { id: actor.id }, data: { tourSeenAt: new Date() } });
  return { ok: true };
});
