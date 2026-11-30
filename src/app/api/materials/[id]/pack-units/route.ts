import { withApi } from "@/lib/api";
import { packUnitsSchema, setPackUnits } from "@/services/pack-units";

/** PUT { packs: [{ name, factor }] } — replace the material's pack units (หน่วยบรรจุ). */
export const PUT = withApi({ permission: "material:write" }, async ({ actor, params, body }) =>
  setPackUnits(actor, params.id, await body(packUnitsSchema)),
);
