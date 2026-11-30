import { withApi } from "@/lib/api";
import { setUsefulLife, usefulLifeSchema } from "@/services/equipment-depreciation";

/** PUT { items: [{ categoryId, years | "" }] } — useful life per equipment category. */
export const PUT = withApi({ permission: "settings:manage" }, async ({ actor, body }) => setUsefulLife(actor, await body(usefulLifeSchema)));
