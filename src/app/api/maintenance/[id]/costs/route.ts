import { withApi } from "@/lib/api";
import { addMaintenanceCost, costLineSchema } from "@/services/maintenance";

export const POST = withApi({}, async ({ actor, params, body }) => addMaintenanceCost(actor, params.id, await body(costLineSchema)));
