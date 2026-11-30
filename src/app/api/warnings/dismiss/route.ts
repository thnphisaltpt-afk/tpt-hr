import { z } from "zod";
import { withApi } from "@/lib/api";
import { dismissSuggestion } from "@/services/warning";

export const POST = withApi({ permission: "warning:write" }, async ({ actor, body }) => dismissSuggestion(actor, (await body(z.object({ key: z.string().min(1).max(120) }))).key));
