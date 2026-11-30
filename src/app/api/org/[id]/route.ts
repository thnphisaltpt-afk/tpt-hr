import { withApi } from "@/lib/api";
import { deleteOrgNode, orgNodeSchema, saveOrgNode } from "@/services/org";

export const PUT = withApi({ permission: "org:write" }, async ({ actor, params, body }) => saveOrgNode(actor, params.id, await body(orgNodeSchema)));
export const DELETE = withApi({ permission: "org:write" }, async ({ actor, params, req }) => deleteOrgNode(actor, params.id, new URL(req.url).searchParams.get("withChildren") === "1"));
