import { withApi } from "@/lib/api";
import { createRequisitionSchema, getRequisition, updateRequisition } from "@/services/requisition";

export const GET = withApi({}, async ({ actor, params }) => getRequisition(actor, params.id));

export const PUT = withApi({}, async ({ actor, params, body }) => updateRequisition(actor, params.id, await body(createRequisitionSchema)));
