import { withApi } from "@/lib/api";
import { advanceSchema, createAdvance } from "@/services/payroll";

export const POST = withApi({ permission: "payroll:write" }, async ({ actor, body }) => {
  const r = await createAdvance(actor, await body(advanceSchema));
  return { id: r.id, docNo: r.docNo };
});
