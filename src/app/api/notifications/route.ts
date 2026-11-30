import { z } from "zod";
import { withApi } from "@/lib/api";
import { listNotifications, markRead, unreadCount } from "@/services/notification";

export const GET = withApi({}, async ({ actor, query }) =>
  query.get("count") === "1" ? { unread: await unreadCount(actor) } : listNotifications(actor, query),
);

/** { ids: [...] } or { all: true } — marks only the caller's own notifications. */
export const POST = withApi({}, async ({ actor, body }) => {
  const data = await body(z.union([z.object({ ids: z.array(z.string()).min(1).max(500) }), z.object({ all: z.literal(true) })]));
  return markRead(actor, "all" in data ? "all" : data.ids);
});
