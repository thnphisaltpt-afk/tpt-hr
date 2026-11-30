import { withApi } from "@/lib/api";
import { setWeeklyOff, weeklyOffSchema } from "@/services/requests";

export const PUT = withApi({ permission: "holiday:manage" }, async ({ actor, body }) => setWeeklyOff(actor, await body(weeklyOffSchema)));
