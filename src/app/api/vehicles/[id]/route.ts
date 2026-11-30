import { withApi } from "@/lib/api";
import { notFound } from "@/lib/errors";
import { deleteVehicle, getVehicleDetail, updateVehicle, vehicleSchema } from "@/services/vehicle";

export const GET = withApi({ permission: "vehicle:read" }, async ({ params }) => {
  const v = await getVehicleDetail(params.id);
  if (!v) throw notFound("รถยนต์");
  return v;
});

export const PUT = withApi({ permission: "vehicle:manage" }, async ({ actor, params, body }) => updateVehicle(actor, params.id, await body(vehicleSchema)));

/** Deletes a never-used vehicle, otherwise deactivates it (response says which). */
export const DELETE = withApi({ permission: "vehicle:manage" }, async ({ actor, params }) => deleteVehicle(actor, params.id));
