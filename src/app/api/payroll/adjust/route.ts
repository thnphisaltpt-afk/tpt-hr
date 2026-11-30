import { withApi } from "@/lib/api";
import { adjustPay, adjustSchema } from "@/services/payroll";

export const POST = withApi({ permission: "payroll:write" }, async ({ actor, body }) => adjustPay(actor, await body(adjustSchema)));
