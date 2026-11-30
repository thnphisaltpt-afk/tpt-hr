import { withApi } from "@/lib/api";
import { deleteWarning } from "@/services/warning";

export const DELETE = withApi({ permission: "warning:write" }, async ({ actor, params }) => deleteWarning(actor, params.id));
