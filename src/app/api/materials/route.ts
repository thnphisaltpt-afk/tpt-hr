import { withApi } from "@/lib/api";
import { createMaterial, listMaterials, materialSchema } from "@/services/material";

export const GET = withApi({ permission: "material:read" }, async ({ query }) => listMaterials(query));

export const POST = withApi({ permission: "material:write" }, async ({ actor, body }) => createMaterial(actor, await body(materialSchema)));
