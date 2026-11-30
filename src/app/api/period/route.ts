import { z } from "zod";
import { withApi } from "@/lib/api";
import { closePeriod, reopenPeriod } from "@/services/period";

const schema = z.object({ action: z.enum(["close", "reopen"]) });

/** POST { action: "close" } closes the next month; { action: "reopen" } re-opens the latest closed month. */
export const POST = withApi({ permission: "settings:manage" }, async ({ actor, body }) => {
  const { action } = await body(schema);
  return action === "close" ? closePeriod(actor) : reopenPeriod(actor);
});
