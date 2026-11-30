import { withApi } from "@/lib/api";
import { createRequisition, createRequisitionSchema, listRequisitions } from "@/services/requisition";

/** List requisitions. Employees without requisition:read_all only see their own. */
export const GET = withApi({}, async ({ actor, query }) => listRequisitions(actor, query));

export const POST = withApi({ permission: "requisition:create" }, async ({ actor, body }) =>
  createRequisition(actor, await body(createRequisitionSchema)),
);
