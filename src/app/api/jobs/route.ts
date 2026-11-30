import { withApi } from "@/lib/api";
import { createJob, jobSchema, listJobs } from "@/services/job";

export const GET = withApi({ permission: "requisition:read_all" }, async ({ actor, query }) => listJobs(actor, query));

export const POST = withApi({ permission: "requisition:approve" }, async ({ actor, body }) => createJob(actor, await body(jobSchema)));
