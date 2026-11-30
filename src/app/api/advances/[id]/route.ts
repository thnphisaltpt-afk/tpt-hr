import { withApi } from "@/lib/api";
import { deleteAdvance } from "@/services/payroll";

export const DELETE = withApi({ permission: "payroll:write" }, async ({ actor, params }) => deleteAdvance(actor, params.id));
