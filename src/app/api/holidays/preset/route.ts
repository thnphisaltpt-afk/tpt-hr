import { withApi } from "@/lib/api";
import { loadPresetHolidays } from "@/services/requests";

export const POST = withApi({ permission: "holiday:manage" }, async ({ actor }) => loadPresetHolidays(actor));
