import { z } from "zod";
import { actionRoute } from "@/lib/api";
import { approveStocktake, recordCounts, recordCountsSchema, rejectStocktake, submitStocktake } from "@/services/stocktake";

const noteSchema = z.object({ note: z.string().max(1000).optional() });
const reasonSchema = z.object({ reason: z.string().trim().min(1).max(1000) });

export const POST = actionRoute({
  counts: { permission: "stocktake:count", run: async ({ actor, params, body }) => recordCounts(actor, params.id, await body(recordCountsSchema)) },
  submit: { permission: "stocktake:count", run: ({ actor, params }) => submitStocktake(actor, params.id) },
  approve: { permission: "stocktake:approve", run: async ({ actor, params, body }) => approveStocktake(actor, params.id, (await body(noteSchema)).note) },
  reject: { permission: "stocktake:approve", run: async ({ actor, params, body }) => rejectStocktake(actor, params.id, (await body(reasonSchema)).reason) },
});
