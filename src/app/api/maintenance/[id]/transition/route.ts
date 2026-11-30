import { withApi } from "@/lib/api";
import { transitionMaintenance, transitionSchema } from "@/services/maintenance";

// Permission depends on the transition; the service checks it (TRANSITIONS table).
export const POST = withApi({}, async ({ actor, params, body }) => transitionMaintenance(actor, params.id, await body(transitionSchema)));
