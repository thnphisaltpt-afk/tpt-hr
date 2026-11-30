import { withApi } from "@/lib/api";
import { deleteJobSheet, jobSheetSchema, saveJobSheet } from "@/services/job-wage";

export const PUT = withApi({ permission: "payroll:write" }, async ({ actor, params, body }) => saveJobSheet(actor, params.id, await body(jobSheetSchema)));
export const DELETE = withApi({ permission: "payroll:write" }, async ({ actor, params }) => deleteJobSheet(actor, params.id));
