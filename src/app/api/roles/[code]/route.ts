import { z } from "zod";
import { withApi } from "@/lib/api";
import { updateRolePermissions } from "@/services/user-admin";

export const PUT = withApi({ permission: "user:manage" }, async ({ actor, params, body }) => {
  const { permissions } = await body(z.object({ permissions: z.array(z.string()).max(100) }));
  return updateRolePermissions(actor, params.code, permissions);
});
