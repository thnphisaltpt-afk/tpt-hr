import { withApi } from "@/lib/api";
import { createHrDocument, hrFormSchema } from "@/services/hr-forms";

export const POST = withApi({ permission: "document:write" }, async ({ actor, body }) => createHrDocument(actor, await body(hrFormSchema)));
