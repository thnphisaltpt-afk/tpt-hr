import { z } from "zod";
import { actionRoute } from "@/lib/api";
import {
  approvePurchaseOrder,
  cancelPurchaseOrder,
  markPurchaseOrderOrdered,
  reasonSchema,
  receiveGoods,
  receiveGoodsSchema,
  submitPurchaseOrder,
} from "@/services/purchasing";

const noteSchema = z.object({ note: z.string().max(1000).optional() });

export const POST = actionRoute({
  submit: { permission: "po:write", run: ({ actor, params }) => submitPurchaseOrder(actor, params.id) },
  approve: { permission: "po:approve", run: async ({ actor, params, body }) => approvePurchaseOrder(actor, params.id, (await body(noteSchema)).note) },
  order: { permission: "po:write", run: ({ actor, params }) => markPurchaseOrderOrdered(actor, params.id) },
  receive: { permission: "po:receive", run: async ({ actor, params, body }) => receiveGoods(actor, params.id, await body(receiveGoodsSchema)) },
  cancel: { permission: "po:write", run: async ({ actor, params, body }) => cancelPurchaseOrder(actor, params.id, await body(reasonSchema)) },
});
