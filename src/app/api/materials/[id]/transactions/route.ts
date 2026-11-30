import { dateRange, paged, paging, withApi } from "@/lib/api";
import { prisma } from "@/lib/db";

/** Stock movement history for one material, filterable by month or date range (SRS 6.4, 6.6). */
export const GET = withApi({ permission: "material:read" }, async ({ params, query }) => {
  const p = paging(query);
  const range = dateRange(query);
  const where = { materialId: params.id, ...(range ? { occurredAt: range } : {}) };
  const [items, total] = await Promise.all([
    prisma.stockTransaction.findMany({ where, orderBy: [{ occurredAt: "desc" }, { txNo: "desc" }], skip: p.skip, take: p.take }),
    prisma.stockTransaction.count({ where }),
  ]);
  return paged(items, total, p);
});
