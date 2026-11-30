import { withApi } from "@/lib/api";
import { companySchema, updateCompany } from "@/services/settings";

export const PUT = withApi({ permission: "settings:manage" }, async ({ actor, body }) => updateCompany(actor, await body(companySchema)));
