import { withApi } from "@/lib/api";
import { createMaintenanceOrder, createMaintenanceSchema, listMaintenance } from "@/services/maintenance";

/** Users without maintenance:read get only the orders they reported. */
export const GET = withApi({}, async ({ actor, query }) => listMaintenance(actor, query));

export const POST = withApi({ permission: "maintenance:create" }, async ({ actor, body }) =>
  createMaintenanceOrder(actor, await body(createMaintenanceSchema)),
);
