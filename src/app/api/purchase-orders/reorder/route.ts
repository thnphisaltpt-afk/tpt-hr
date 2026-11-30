import { withApi } from "@/lib/api";
import {
  createReorderPurchaseOrders,
  createReorderSchema,
  reorderSuggestions,
} from "@/services/reorder";

/** Materials at or below minimum with a suggested quantity, price and shop. */
export const GET = withApi({ permission: "po:read" }, async () => ({
  lines: await reorderSuggestions(),
}));

/** Create one draft purchase order per shop from the ticked lines. */
export const POST = withApi(
  { permission: "po:write" },
  async ({ actor, body }) =>
    createReorderPurchaseOrders(actor, await body(createReorderSchema)),
);
