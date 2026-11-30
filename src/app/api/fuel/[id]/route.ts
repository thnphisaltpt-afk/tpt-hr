import { withApi } from "@/lib/api";
import { deleteFuel, fuelSchema, updateFuel } from "@/services/vehicle";

export const PUT = withApi({ permission: "vehicle:use" }, async ({ actor, params, body }) => updateFuel(actor, params.id, await body(fuelSchema)));

export const DELETE = withApi({ permission: "vehicle:use" }, async ({ actor, params }) => {
  await deleteFuel(actor, params.id);
  return { deleted: true };
});
