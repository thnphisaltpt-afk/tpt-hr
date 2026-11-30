import { withApi } from "@/lib/api";
import { createTrip, createTripSchema, listTrips } from "@/services/vehicle";

export const GET = withApi({ permission: "vehicle:read" }, async ({ query }) => listTrips(query));

export const POST = withApi({ permission: "vehicle:use" }, async ({ actor, body }) => createTrip(actor, await body(createTripSchema)));
