import { withApi } from "@/lib/api";
import { createFuel, fuelSchema, listFuel } from "@/services/vehicle";

export const GET = withApi({ permission: "vehicle:read" }, async ({ query }) => listFuel(query));

export const POST = withApi({ permission: "vehicle:use" }, async ({ actor, body }) => createFuel(actor, await body(fuelSchema)));
