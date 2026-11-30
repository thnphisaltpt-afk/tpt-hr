import { actionRoute } from "@/lib/api";
import {
  approveRequisition,
  approveRequisitionSchema,
  cancelRequisition,
  issueRequisition,
  issueRequisitionSchema,
  reasonSchema,
  rejectRequisition,
  submitRequisition,
} from "@/services/requisition";

export const POST = actionRoute({
  submit: { run: ({ actor, params }) => submitRequisition(actor, params.id) },
  approve: { permission: "requisition:approve", run: async ({ actor, params, body }) => approveRequisition(actor, params.id, await body(approveRequisitionSchema)) },
  reject: { permission: "requisition:approve", run: async ({ actor, params, body }) => rejectRequisition(actor, params.id, await body(reasonSchema)) },
  cancel: { run: async ({ actor, params, body }) => cancelRequisition(actor, params.id, await body(reasonSchema)) },
  issue: { permission: "stock:issue", run: async ({ actor, params, body }) => issueRequisition(actor, params.id, await body(issueRequisitionSchema)) },
});
