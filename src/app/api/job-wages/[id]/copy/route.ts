import { withApi } from "@/lib/api";
import { copyJobSheet } from "@/services/job-wage";

export const POST = withApi({ permission: "payroll:write" }, async ({ actor, params }) => copyJobSheet(actor, params.id));
