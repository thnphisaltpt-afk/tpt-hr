import { withApi } from "@/lib/api";
import { addRequisitionExpense, expenseSchema } from "@/services/requisition-expense";

/** Add a bill (advance payment or emergency purchase) to a requisition's job. */
export const POST = withApi({ permission: "requisition:create" }, async ({ actor, params, body }) => addRequisitionExpense(actor, params.id, await body(expenseSchema)));
