import { withApi } from "@/lib/api";
import { getMaintenanceDetail, updateMaintenanceOrder, updateMaintenanceSchema } from "@/services/maintenance";

export const GET = withApi({}, async ({ actor, params }) => {
  const { name, ...detail } = await getMaintenanceDetail(actor, params.id);
  return { ...detail, names: Object.fromEntries(name) };
});

export const PATCH = withApi({ permission: "maintenance:work" }, async ({ actor, params, body }) =>
  updateMaintenanceOrder(actor, params.id, await body(updateMaintenanceSchema)),
);
