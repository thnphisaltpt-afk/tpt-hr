import { withApi } from "@/lib/api";
import { createPurchaseOrder, createPurchaseOrderSchema, listPurchaseOrders } from "@/services/purchasing";

export const GET = withApi({ permission: "po:read" }, async ({ query }) => listPurchaseOrders(query));

export const POST = withApi({ permission: "po:write" }, async ({ actor, body }) =>
  createPurchaseOrder(actor, await body(createPurchaseOrderSchema)),
);
