import { withApi } from "@/lib/api";
import {
  bulkApproveRequisitions,
  bulkApproveSchema,
} from "@/services/bulk-approve";

/** Approve the ticked requisitions at their full requested quantities; returns which went through and which did not. */
export const POST = withApi(
  { permission: "requisition:approve" },
  async ({ actor, body }) =>
    bulkApproveRequisitions(actor, await body(bulkApproveSchema)),
);
