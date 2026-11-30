import { withApi } from "@/lib/api";
import { createPurchaseOrderSchema, getPurchaseOrderDetail, updatePurchaseOrder } from "@/services/purchasing";

export const GET = withApi({ permission: "po:read" }, async ({ params }) => {
  const { name, ...po } = await getPurchaseOrderDetail(params.id);
  return { ...po, names: Object.fromEntries(name) };
});

export const PUT = withApi({ permission: "po:write" }, async ({ actor, params, body }) =>
  updatePurchaseOrder(actor, params.id, await body(createPurchaseOrderSchema)),
);
