import { withApi } from "@/lib/api";
import { createVehicle, listVehicles, vehicleSchema } from "@/services/vehicle";

export const GET = withApi({ permission: "vehicle:read" }, async () => listVehicles());

export const POST = withApi({ permission: "vehicle:manage" }, async ({ actor, body }) => createVehicle(actor, await body(vehicleSchema)));
