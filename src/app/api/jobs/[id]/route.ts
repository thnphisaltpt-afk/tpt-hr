import { withApi } from "@/lib/api";
import { deleteJob, getJobSummary, jobSchema, updateJob } from "@/services/job";

/** The job summary: every linked requisition with its cost, the totals, materials, bills and equipment. */
export const GET = withApi({ permission: "requisition:read_all" }, async ({ actor, params }) => getJobSummary(actor, params.id));

export const PUT = withApi({ permission: "requisition:approve" }, async ({ actor, params, body }) => updateJob(actor, params.id, await body(jobSchema)));

/** Only a job without requisitions can be deleted. */
export const DELETE = withApi({ permission: "requisition:approve" }, async ({ actor, params }) => deleteJob(actor, params.id));
