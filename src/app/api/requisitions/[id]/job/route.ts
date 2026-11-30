import { withApi } from "@/lib/api";
import { setJobSchema, setRequisitionJob } from "@/services/job";

/** Put the requisition into a job, move it to another, or take it out ({ jobId: null }). */
export const PUT = withApi({ permission: "requisition:create" }, async ({ actor, params, body }) => setRequisitionJob(actor, params.id, await body(setJobSchema)));
