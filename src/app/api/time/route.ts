import { withApi } from "@/lib/api";
import { clock, clockSchema } from "@/services/time";

export const POST = withApi({}, async ({ actor, body }) => clock(actor, await body(clockSchema)));
