import { withApi } from "@/lib/api";
import { notFound } from "@/lib/errors";
import { cancelOt, decideOt, decideSchema } from "@/services/requests";

/** POST /api/ot/:id/decide { approve, note } | cancel */
export const POST = withApi({}, async ({ actor, params, body }) => {
  if (params.action === "decide") return decideOt(actor, params.id, await body(decideSchema));
  if (params.action === "cancel") return cancelOt(actor, params.id);
  throw notFound("คำสั่ง");
});
