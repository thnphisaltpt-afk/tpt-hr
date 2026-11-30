import { withApi } from "@/lib/api";
import { changeEquipmentStatus, changeStatusSchema } from "@/services/equipment";

export const POST = withApi({ permission: "equipment:write" }, async ({ actor, params, body }) =>
  changeEquipmentStatus(actor, params.id, await body(changeStatusSchema)),
);
