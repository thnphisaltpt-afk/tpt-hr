import { withApi } from "@/lib/api";
import { writeAudit } from "@/lib/audit";
import { prisma } from "@/lib/db";
import { startUpdate, updateInfo } from "@/services/updater";

/** GET ?force=1 → is there a newer version on GitHub · POST → start updating (the system restarts in 1–3 minutes). */
export const GET = withApi({ permission: "settings:manage" }, async ({ req }) => updateInfo(new URL(req.url).searchParams.get("force") === "1"));
export const POST = withApi({ permission: "settings:manage" }, async ({ actor }) => {
  const r = await startUpdate();
  await writeAudit(prisma as never, actor, { action: "UPDATE", module: "system", refId: "update", note: "เริ่มอัปเดตระบบจากหน้าเว็บ" });
  return r;
});
