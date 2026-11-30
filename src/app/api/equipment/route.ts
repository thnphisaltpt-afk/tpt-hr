import { withApi } from "@/lib/api";
import { createEquipment, equipmentSchema, listEquipment } from "@/services/equipment";

export const GET = withApi({ permission: "equipment:read" }, async ({ query }) => listEquipment(query));

export const POST = withApi({ permission: "equipment:write" }, async ({ actor, body }) => createEquipment(actor, await body(equipmentSchema)));
