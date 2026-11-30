import { withApi } from "@/lib/api";
import { can } from "@/lib/authz";
import {
  listTemplates,
  saveTemplate,
  templateSchema,
} from "@/services/requisition-template";

/** Templates this user may use (own + shared), and whether they may share one. */
export const GET = withApi(
  { permission: "requisition:create" },
  async ({ actor }) => ({
    templates: await listTemplates(actor),
    canShare: can(actor, "requisition:approve"),
  }),
);

/** Create a template. */
export const POST = withApi(
  { permission: "requisition:create" },
  async ({ actor, body }) => saveTemplate(actor, await body(templateSchema)),
);
