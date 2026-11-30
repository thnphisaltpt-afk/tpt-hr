import { withApi } from "@/lib/api";
import { deleteRequisitionExpense, expenseSchema, updateRequisitionExpense } from "@/services/requisition-expense";

export const PUT = withApi({ permission: "requisition:create" }, async ({ actor, params, body }) => updateRequisitionExpense(actor, params.id, await body(expenseSchema)));

export const DELETE = withApi({ permission: "requisition:create" }, async ({ actor, params }) => {
  await deleteRequisitionExpense(actor, params.id);
  return { deleted: true };
});
