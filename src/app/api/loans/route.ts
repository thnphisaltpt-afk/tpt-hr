import { withApi } from "@/lib/api";
import { listLoans, loanSchema } from "@/services/loan";
import { createRequisition } from "@/services/requisition";

/** Users without loan:read_all get only their own loans. */
export const GET = withApi({}, async ({ actor, query }) => listLoans(actor, query));

/** Borrowing equipment is a requisition (one document for materials and equipment); this keeps the old endpoint working. */
export const POST = withApi({ permission: "loan:create" }, async ({ actor, body }) => {
  const d = loanSchema.parse(await body(loanSchema));
  return createRequisition(actor, { purpose: d.purpose, note: d.note, submit: d.submit, departmentId: d.departmentId, equipmentIds: d.equipmentIds, dueAt: d.dueAt });
});
