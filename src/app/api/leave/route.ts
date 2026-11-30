import { withApi } from "@/lib/api";
import { createLeave, leaveSchema } from "@/services/requests";

export const POST = withApi({}, async ({ actor, body }) => {
  const r = await createLeave(actor, await body(leaveSchema));
  return { id: r.id, docNo: r.docNo, status: r.status };
});
