import { withApi } from "@/lib/api";
import { notFound } from "@/lib/errors";
import { isMasterType, masterSchema, updateMaster } from "@/services/settings";

export const PUT = withApi({ permission: "settings:manage" }, async ({ actor, params, body }) => {
  if (!isMasterType(params.type)) throw notFound("ประเภทข้อมูล");
  return updateMaster(actor, params.type, params.id, await body(masterSchema));
});
