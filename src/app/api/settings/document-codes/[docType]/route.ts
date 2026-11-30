import { withApi } from "@/lib/api";
import { docFormatSchema, updateDocFormat } from "@/services/settings";

export const PUT = withApi({ permission: "settings:manage" }, async ({ actor, params, body }) => updateDocFormat(actor, params.docType, await body(docFormatSchema)));
