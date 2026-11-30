import { withApi } from "@/lib/api";
import { recordService, serviceDoneSchema } from "@/services/vehicle";

/** Record a completed service (date + mileage) and set the next one. */
export const POST = withApi(
  { permission: "vehicle:manage" },
  async ({ actor, params, body }) =>
    recordService(actor, params.id, await body(serviceDoneSchema)),
);
