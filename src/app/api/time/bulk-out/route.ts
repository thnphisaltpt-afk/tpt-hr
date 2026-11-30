import { withApi } from "@/lib/api";
import { bulkClockOut, bulkOutSchema } from "@/services/time";

export const POST = withApi({ permission: "time:write" }, async ({ actor, body }) => bulkClockOut(actor, await body(bulkOutSchema)));
