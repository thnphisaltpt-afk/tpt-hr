import { withApi } from "@/lib/api";
import { createOt, otSchema } from "@/services/requests";

export const POST = withApi({}, async ({ actor, body }) => {
  const r = await createOt(actor, await body(otSchema));
  return { id: r.id, docNo: r.docNo, status: r.status };
});
