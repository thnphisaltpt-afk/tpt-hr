import { withApi } from "@/lib/api";
import { removeHoliday } from "@/services/requests";

export const DELETE = withApi({ permission: "holiday:manage" }, async ({ actor, params }) => removeHoliday(actor, params.id));
