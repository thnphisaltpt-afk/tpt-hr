import { withApi } from "@/lib/api";
import { issueWarning, warningSchema } from "@/services/warning";

export const POST = withApi({ permission: "warning:write" }, async ({ actor, body }) => issueWarning(actor, await body(warningSchema)));
