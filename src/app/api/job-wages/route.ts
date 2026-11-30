import { withApi } from "@/lib/api";
import { bangkokNow } from "@/lib/clock";
import { createJobSheet } from "@/services/job-wage";

export const POST = withApi({ permission: "payroll:write" }, async ({ actor }) => createJobSheet(actor, bangkokNow().date));
