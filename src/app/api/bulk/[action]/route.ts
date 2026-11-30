import { withApi } from "@/lib/api";
import { AppError } from "@/lib/errors";
import { bulkSchema, isBulkAction, runBulk } from "@/services/bulk-ops";

/** Run one bulk action on the ticked records; returns which went through and which did not (with the reason). */
export const POST = withApi({}, async ({ actor, params, body }) => {
  if (!isBulkAction(params.action)) throw new AppError("NOT_FOUND", "ไม่พบคำสั่ง", 404);
  return runBulk(actor, params.action, await body(bulkSchema));
});
