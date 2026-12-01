import { withApi } from "@/lib/api";
import { deleteHrDocument } from "@/services/hr-forms";

export const DELETE = withApi({ permission: "document:write" }, async ({ actor, params }) => deleteHrDocument(actor, params.id));
