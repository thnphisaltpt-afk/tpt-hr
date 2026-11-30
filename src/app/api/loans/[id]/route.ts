import { withApi } from "@/lib/api";
import { getLoanDetail, loanSchema, updateLoan } from "@/services/loan";

export const GET = withApi({}, async ({ actor, params }) => {
  const { name, ...loan } = await getLoanDetail(actor, params.id);
  return { ...loan, names: Object.fromEntries(name) };
});

export const PUT = withApi({}, async ({ actor, params, body }) => updateLoan(actor, params.id, await body(loanSchema)));
