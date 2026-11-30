import { withApi } from "@/lib/api";
import { receiptInvoicesSchema, updateReceiptInvoices } from "@/services/purchasing";

/** Replace the delivery note / tax invoice numbers of one goods receipt. */
export const PUT = withApi({ permission: "po:receive" }, async ({ actor, params, body }) => updateReceiptInvoices(actor, params.id, await body(receiptInvoicesSchema)));
