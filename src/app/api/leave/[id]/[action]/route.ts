import { withApi } from "@/lib/api";
import { notFound } from "@/lib/errors";
import { cancelLeave, decideLeave, decideSchema } from "@/services/requests";

/** POST /api/leave/:id/decide { approve, note } | cancel */
export const POST = withApi({}, async ({ actor, params, body }) => {
  if (params.action === "decide") return decideLeave(actor, params.id, await body(decideSchema));
  if (params.action === "cancel") return cancelLeave(actor, params.id);
  throw notFound("คำสั่ง");
});
