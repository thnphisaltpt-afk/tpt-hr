import { z } from "zod";
import { actionRoute } from "@/lib/api";
import { approveLoan, cancelLoan, issueLoan, issueSchema, reasonSchema, rejectLoan, returnLoan, returnSchema, submitLoan } from "@/services/loan";

const noteSchema = z.object({ note: z.string().max(1000).optional() });

export const POST = actionRoute({
  submit: { run: ({ actor, params }) => submitLoan(actor, params.id) },
  approve: { permission: "loan:approve", run: async ({ actor, params, body }) => approveLoan(actor, params.id, (await body(noteSchema)).note) },
  reject: { permission: "loan:approve", run: async ({ actor, params, body }) => rejectLoan(actor, params.id, await body(reasonSchema)) },
  cancel: { run: async ({ actor, params, body }) => cancelLoan(actor, params.id, await body(reasonSchema)) },
  issue: { permission: "loan:handle", run: async ({ actor, params, body }) => issueLoan(actor, params.id, await body(issueSchema)) },
  return: { permission: "loan:handle", run: async ({ actor, params, body }) => returnLoan(actor, params.id, await body(returnSchema)) },
});
