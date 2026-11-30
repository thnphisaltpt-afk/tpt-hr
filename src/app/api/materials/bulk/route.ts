import { withApi } from "@/lib/api";
import { bulkMaterialsSchema, bulkUpdateMaterials } from "@/services/bulk-edit";

/** Save the rows changed in the bulk-edit table (minimum, price, main shop, location). */
export const PUT = withApi(
  { permission: "material:write" },
  async ({ actor, body }) =>
    bulkUpdateMaterials(actor, await body(bulkMaterialsSchema)),
);
