import { withApi } from "@/lib/api";
import { setJobSchema, setTripJob } from "@/services/job";

/** Put the vehicle trip into a job, move it to another, or take it out ({ jobId: null }). */
export const PUT = withApi({ permission: "vehicle:use" }, async ({ actor, params, body }) => setTripJob(actor, params.id, await body(setJobSchema)));
