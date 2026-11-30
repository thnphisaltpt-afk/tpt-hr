import { z } from "zod";
import { withApi } from "@/lib/api";
import { prisma } from "@/lib/db";
import { notFound } from "@/lib/errors";
import { deleteMaterial, materialSchema, updateMaterial } from "@/services/material";

export const GET = withApi({ permission: "material:read" }, async ({ params }) => {
  const m = await prisma.material.findUnique({ where: { id: params.id }, include: { unit: true, category: true } });
  if (!m) throw notFound("วัสดุ");
  return m;
});

export const PUT = withApi({ permission: "material:write" }, async ({ actor, params, body }) =>
  updateMaterial(actor, params.id, await body(materialSchema.extend({ status: z.enum(["ACTIVE", "INACTIVE"]).optional() }))),
);

/** Deletes a never-used material, otherwise deactivates it (response says which). */
export const DELETE = withApi({ permission: "material:write" }, async ({ actor, params, body }) => {
  const { reason } = await body(z.object({ reason: z.string().trim().min(1, "กรุณาระบุเหตุผล").max(1000) }));
  return deleteMaterial(actor, params.id, reason);
});
