import { withApi } from "@/lib/api";
import {
  deleteTemplate,
  saveTemplate,
  templateSchema,
} from "@/services/requisition-template";

/** Replace a template's name, sharing and items. */
export const PUT = withApi(
  { permission: "requisition:create" },
  async ({ actor, params, body }) =>
    saveTemplate(actor, { ...(await body(templateSchema)), id: params.id }),
);

export const DELETE = withApi(
  { permission: "requisition:create" },
  async ({ actor, params }) => deleteTemplate(actor, params.id),
);
