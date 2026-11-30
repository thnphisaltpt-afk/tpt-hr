import { withApi } from "@/lib/api";
import { removeMaintenanceCost } from "@/services/maintenance";

export const DELETE = withApi({}, async ({ actor, params }) => removeMaintenanceCost(actor, params.id, params.costId));
