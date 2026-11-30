import { actionRoute } from "@/lib/api";
import { closeJob, linkRequisitions, linkSchema, linkTrips, linkTripsSchema, reopenJob } from "@/services/job";

export const POST = actionRoute({
  close: { permission: "requisition:approve", run: ({ actor, params }) => closeJob(actor, params.id) },
  reopen: { permission: "requisition:approve", run: ({ actor, params }) => reopenJob(actor, params.id) },
  link: { permission: "requisition:approve", run: async ({ actor, params, body }) => linkRequisitions(actor, params.id, await body(linkSchema)) },
  "link-trips": { permission: "requisition:approve", run: async ({ actor, params, body }) => linkTrips(actor, params.id, await body(linkTripsSchema)) },
});
