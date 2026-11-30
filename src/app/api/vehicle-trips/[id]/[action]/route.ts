import { actionRoute } from "@/lib/api";
import { cancelTrip, cancelTripSchema, returnTrip, returnTripSchema } from "@/services/vehicle";

export const POST = actionRoute({
  return: { permission: "vehicle:use", run: async ({ actor, params, body }) => returnTrip(actor, params.id, await body(returnTripSchema)) },
  cancel: { permission: "vehicle:use", run: async ({ actor, params, body }) => cancelTrip(actor, params.id, await body(cancelTripSchema)) },
});
