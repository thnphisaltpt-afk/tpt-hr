import { z } from "zod";
import { actionRoute } from "@/lib/api";
import { acceptMaterialReturn, acceptMaterialReturnSchema, rejectMaterialReturn } from "@/services/material-return";

const reasonSchema = z.object({ reason: z.string().trim().min(1).max(1000) });

export const POST = actionRoute({
  accept: { permission: "return:inspect", run: async ({ actor, params, body }) => acceptMaterialReturn(actor, params.id, await body(acceptMaterialReturnSchema)) },
  reject: { permission: "return:inspect", run: async ({ actor, params, body }) => rejectMaterialReturn(actor, params.id, (await body(reasonSchema)).reason) },
});
