import { withApi } from "@/lib/api";
import { notFound } from "@/lib/errors";
import { createMaster, isMasterType, listMaster, masterSchema } from "@/services/settings";

export const GET = withApi({ permission: "settings:manage" }, async ({ params }) => {
  if (!isMasterType(params.type)) throw notFound("ประเภทข้อมูล");
  return listMaster(params.type);
});

export const POST = withApi({ permission: "settings:manage" }, async ({ actor, params, body }) => {
  if (!isMasterType(params.type)) throw notFound("ประเภทข้อมูล");
  return createMaster(actor, params.type, await body(masterSchema));
});
