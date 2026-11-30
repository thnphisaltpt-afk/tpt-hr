import { z } from "zod";
import { withApi } from "@/lib/api";
import { notFound } from "@/lib/errors";
import { linkUser, reissueQr, resignEmployee, resignSchema } from "@/services/employee";

/** POST /api/employees/:id/reissue-qr | resign | link-user */
export const POST = withApi({}, async ({ actor, params, body }) => {
  switch (params.action) {
    case "reissue-qr":
      return reissueQr(actor, params.id);
    case "resign":
      return resignEmployee(actor, params.id, await body(resignSchema));
    case "link-user":
      return linkUser(actor, params.id, (await body(z.object({ userId: z.string().nullable() }))).userId);
    default:
      throw notFound("คำสั่ง");
  }
});
