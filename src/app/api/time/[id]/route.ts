import { withApi } from "@/lib/api";
import { deleteLog, editLogSchema, updateLog } from "@/services/time";

export const PUT = withApi({ permission: "time:write" }, async ({ actor, params, body }) => updateLog(actor, params.id, await body(editLogSchema)));
export const DELETE = withApi({ permission: "time:write" }, async ({ actor, params }) => deleteLog(actor, params.id));
