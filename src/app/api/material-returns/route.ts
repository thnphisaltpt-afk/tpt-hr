import { withApi } from "@/lib/api";
import { createMaterialReturn, createMaterialReturnSchema, listMaterialReturns } from "@/services/material-return";

export const GET = withApi({}, async ({ actor, query }) => listMaterialReturns(actor, query));

export const POST = withApi({ permission: "return:create" }, async ({ actor, body }) =>
  createMaterialReturn(actor, await body(createMaterialReturnSchema)),
);
