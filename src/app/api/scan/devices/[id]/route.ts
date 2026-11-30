import { z } from "zod";
import { withApi } from "@/lib/api";
import { setDeviceActive } from "@/services/scan";

export const PUT = withApi({ permission: "time:devices" }, async ({ actor, params, body }) =>
  setDeviceActive(actor, params.id, (await body(z.object({ isActive: z.boolean() }))).isActive),
);
