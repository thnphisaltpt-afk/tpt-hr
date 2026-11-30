import { withApi } from "@/lib/api";
import { createStocktake, createStocktakeSchema, listStocktakes } from "@/services/stocktake";

export const GET = withApi({ permission: "stocktake:read" }, async ({ query }) => listStocktakes(query));

export const POST = withApi({ permission: "stocktake:count" }, async ({ actor, body }) =>
  createStocktake(actor, await body(createStocktakeSchema)),
);
