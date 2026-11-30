import { withApi } from "@/lib/api";
import { can } from "@/lib/authz";
import { prisma } from "@/lib/db";

const STATUS_TH: Record<string, string> = { PENDING: "รออนุมัติ", APPROVED: "อนุมัติแล้ว", REJECTED: "ไม่อนุมัติ", CANCELLED: "ยกเลิก" };

/**
 * Command bar lookup: records matching what was typed, only those the user may see, a few per kind.
 * Someone without employee:read finds only themselves.
 */
export const GET = withApi({}, async ({ actor, query }) => {
  const q = (query.get("q") ?? "").trim().slice(0, 80);
  if (q.length < 1) return { employees: [], documents: [] };
  const like = { contains: q, mode: "insensitive" as const };
  const mine = { employee: { userId: actor.id } };
  const [employees, ots, leaves, warns] = await Promise.all([
    prisma.employee.findMany({
      where: { status: "ACTIVE", OR: [{ code: like }, { fullName: like }, { nickname: like }], ...(can(actor, "employee:read") ? {} : { userId: actor.id }) },
      take: 6,
      orderBy: { code: "asc" },
      select: { id: true, code: true, fullName: true, department: { select: { name: true } } },
    }),
    prisma.otRequest.findMany({
      where: { docNo: like, ...(can(actor, "ot:read_all") ? {} : mine) },
      take: 4,
      orderBy: { workDate: "desc" },
      select: { id: true, docNo: true, status: true, employee: { select: { fullName: true } } },
    }),
    prisma.leaveRecord.findMany({
      where: { docNo: like, ...(can(actor, "leave:read_all") ? {} : mine) },
      take: 4,
      orderBy: { fromDate: "desc" },
      select: { id: true, docNo: true, type: true, status: true, employee: { select: { fullName: true } } },
    }),
    can(actor, "warning:read")
      ? prisma.warningLetter.findMany({ where: { docNo: like }, take: 4, orderBy: { date: "desc" }, select: { id: true, docNo: true, type: true, status: true } })
      : [],
  ]);
  return {
    employees: employees.map((e) => ({ id: e.id, code: e.code, name: e.fullName, dept: e.department?.name ?? null })),
    documents: [
      ...ots.map((o) => ({ kind: "ใบขอ OT", href: `/ot/${o.id}`, docNo: o.docNo ?? "-", title: o.employee.fullName, status: STATUS_TH[o.status] ?? o.status })),
      ...leaves.map((l) => ({ kind: l.type, href: `/leave/${l.id}`, docNo: l.docNo ?? "-", title: l.employee.fullName, status: STATUS_TH[l.status] ?? l.status })),
      ...warns.map((w) => ({ kind: "หนังสือตักเตือน", href: `/warnings/${w.id}`, docNo: w.docNo, title: w.type, status: w.status })),
    ],
  };
});
