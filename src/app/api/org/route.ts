import { withApi } from "@/lib/api";
import { orgNodeSchema, saveOrgNode } from "@/services/org";

export const POST = withApi({ permission: "org:write" }, async ({ actor, body }) => saveOrgNode(actor, null, await body(orgNodeSchema)));
