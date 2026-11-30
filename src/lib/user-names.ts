import { prisma } from "@/lib/db";

/** Full names for a set of user ids (missing ones fall back to "-" at the call site). */
export async function userNames(ids: (string | null | undefined)[]) {
  const list = [...new Set(ids.filter((x): x is string => !!x))];
  if (!list.length) return new Map<string, string>();
  const rows = await prisma.user.findMany({ where: { id: { in: list } }, select: { id: true, fullName: true } });
  return new Map(rows.map((u) => [u.id, u.fullName]));
}
