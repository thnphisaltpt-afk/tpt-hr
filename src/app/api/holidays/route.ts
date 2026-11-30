import { withApi } from "@/lib/api";
import { addHoliday, holidaySchema } from "@/services/requests";

export const POST = withApi({ permission: "holiday:manage" }, async ({ actor, body }) => addHoliday(actor, await body(holidaySchema)));
