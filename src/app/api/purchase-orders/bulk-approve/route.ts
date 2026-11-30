import { withApi } from "@/lib/api";
import {
  bulkApprovePurchaseOrders,
  bulkApproveSchema,
} from "@/services/bulk-approve";

/** Approve the ticked purchase orders; returns which went through and which did not. */
export const POST = withApi(
  { permission: "po:approve" },
  async ({ actor, body }) =>
    bulkApprovePurchaseOrders(actor, await body(bulkApproveSchema)),
);
