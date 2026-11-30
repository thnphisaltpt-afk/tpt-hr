import type { Metadata } from "next";
import { BulkApproveList } from "@/components/bulk-approve-list";
import { PageHeader } from "@/components/ui/page-header";
import { requireActor } from "@/lib/auth/current";
import { can } from "@/lib/authz";
import { prisma } from "@/lib/db";
import { fmtDateTime } from "@/lib/format";
import { selfApprovalAllowed } from "@/lib/self-approval";

export const metadata: Metadata = { title: "อนุมัติใบเบิกหลายใบ" };

export default async function BulkApproveRequisitionsPage() {
  const actor = await requireActor("requisition:approve");
  const [reqs, selfOk] = await Promise.all([
    prisma.requisition.findMany({
      where: { status: "PENDING_APPROVAL" },
      orderBy: { requestedAt: "asc" },
      include: {
        items: { include: { material: { select: { name: true } } } },
        loan: { select: { status: true, items: { select: { id: true } } } },
        job: { select: { docNo: true } },
      },
    }),
    selfApprovalAllowed(),
  ]);
  const users = new Map(
    (
      await prisma.user.findMany({
        where: { id: { in: reqs.map((r) => r.requesterId) } },
        select: { id: true, fullName: true },
      })
    ).map((u) => [u.id, u.fullName]),
  );
  const canLoan = can(actor, "loan:approve");
  return (
    <>
      <PageHeader
        title="อนุมัติใบเบิกหลายใบ"
        description="ติ๊กเลือกใบเบิกที่รออนุมัติ แล้วกดอนุมัติครั้งเดียว (อนุมัติเต็มจำนวนที่ขอ)"
      />
      <BulkApproveList
        endpoint="/api/requisitions/bulk-approve"
        noun="ใบ"
        rows={reqs.map((r) => {
          const loan = r.loan && r.loan.status !== "CANCELLED" ? r.loan : null;
          const names = r.items.map(
            (i) => `${i.material.name} ×${Number(i.requestedQty)}`,
          );
          return {
            id: r.id,
            docNo: r.docNo,
            href: `/requisitions/${r.id}`,
            title: r.purpose,
            detail: [
              names.slice(0, 4).join(", ") +
                (names.length > 4 ? ` และอีก ${names.length - 4} รายการ` : ""),
              loan ? `ยืมอุปกรณ์ ${loan.items.length} รายการ` : "",
              r.job ? `งาน ${r.job.docNo}` : "",
            ]
              .filter(Boolean)
              .join(" · "),
            by: users.get(r.requesterId) ?? "-",
            when: fmtDateTime(r.requestedAt),
            blocked:
              r.requesterId === actor.id && !selfOk
                ? "ใบของตนเอง (อนุมัติเองไม่ได้)"
                : loan && !canLoan
                  ? "มีการยืมอุปกรณ์ ต้องมีสิทธิ์อนุมัติการยืม"
                  : undefined,
          };
        })}
      />
    </>
  );
}
