import { withApi } from "@/lib/api";
import { depreciationSchema, updateDepreciation } from "@/services/vehicle-depreciation";

export const PUT = withApi({ permission: "vehicle:manage" }, async ({ actor, params, body }) => updateDepreciation(actor, params.id, await body(depreciationSchema)));
