import { withApi } from "@/lib/api";
import { linkableRequisitions, linkableTrips } from "@/services/job";

/** Requisitions (or, with ?kind=trip, vehicle trips) not in any job yet, for the "เพิ่มเข้างาน" pickers. */
export const GET = withApi({ permission: "requisition:approve" }, async ({ actor, query }) =>
  query.get("kind") === "trip" ? linkableTrips(actor, query.get("q")) : linkableRequisitions(actor, query.get("q")),
);
