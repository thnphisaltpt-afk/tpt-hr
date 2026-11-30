import { z } from "zod";
import { withApi } from "@/lib/api";
import { notFound } from "@/lib/errors";
import { ackSchema, acknowledgeWarning, cancelWarning } from "@/services/warning";

/** POST /api/warnings/:id/ack { refused?, witness? } | cancel { reason? } */
export const POST = withApi({}, async ({ actor, params, body }) => {
  if (params.action === "ack") return acknowledgeWarning(actor, params.id, await body(ackSchema));
  if (params.action === "cancel") return cancelWarning(actor, params.id, (await body(z.object({ reason: z.string().max(300).optional() }))).reason);
  throw notFound("คำสั่ง");
});
