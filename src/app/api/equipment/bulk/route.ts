import { withApi } from "@/lib/api";
import { bulkEquipmentSchema, bulkUpdateEquipment } from "@/services/bulk-edit";

/** Save the rows changed in the bulk-edit table (location, department, custodian, PM interval and date). */
export const PUT = withApi(
  { permission: "equipment:write" },
  async ({ actor, body }) =>
    bulkUpdateEquipment(actor, await body(bulkEquipmentSchema)),
);
