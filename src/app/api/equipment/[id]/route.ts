import { z } from "zod";
import { withApi } from "@/lib/api";
import { notFound } from "@/lib/errors";
import { deleteEquipment, equipmentSchema, getEquipmentDetail, updateEquipment } from "@/services/equipment";

export const GET = withApi({ permission: "equipment:read" }, async ({ params }) => {
  const detail = await getEquipmentDetail(params.id);
  if (!detail) throw notFound("อุปกรณ์");
  return detail;
});

export const PUT = withApi({ permission: "equipment:write" }, async ({ actor, params, body }) => updateEquipment(actor, params.id, await body(equipmentSchema)));

/** Deletes a never-used record, otherwise retires it (response says which). */
export const DELETE = withApi({ permission: "equipment:retire" }, async ({ actor, params, body }) => {
  const { reason } = await body(z.object({ reason: z.string().trim().min(1, "กรุณาระบุเหตุผล").max(1000) }));
  return deleteEquipment(actor, params.id, reason);
});
