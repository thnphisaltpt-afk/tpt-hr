import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { StatusBadge } from "@/components/ui/badge";
import { DefinitionGrid, DetailBody, DetailHeader, MetaList, Section } from "@/components/ui/page-header";
import { DecisionButtons } from "@/components/hr/decision-buttons";
import { requireActor } from "@/lib/auth/current";
import { can } from "@/lib/authz";
import { prisma } from "@/lib/db";
import { forbidden } from "@/lib/errors";
import { fmtDateTime, fmtDay, fmtNumber } from "@/lib/format";
import { LEAVE_TYPES } from "@/lib/ot";
import { REQUEST_STATUS } from "@/lib/request-status";
import { selfApprovalAllowed } from "@/lib/self-approval";
import { AUDIT_ACTION_LABEL } from "@/services/audit-log";
import { leaveBalance } from "@/services/requests";

export const metadata: Metadata = { title: "ใบลา" };

export default async function LeaveDetail({ params }: { params: Promise<{ id: string }> }) {
  const actor = await requireActor("leave:request");
  const { id } = await params;
  const r = await prisma.leaveRecord.findUnique({ where: { id }, include: { employee: { select: { id: true, code: true, fullName: true, userId: true } } } });
  if (!r) notFound();
  const mine = r.requestedById === actor.id || r.employee.userId === actor.id;
  if (!mine && !can(actor, "leave:read_all")) throw forbidden("ดูใบลานี้");
  const [history, users, selfOk, balance] = await Promise.all([
    prisma.auditLog.findMany({ where: { module: "leave", refId: id }, orderBy: { createdAt: "asc" } }),
    prisma.user.findMany({ where: { id: { in: [r.requestedById, r.decidedById].filter((x): x is string => !!x) } }, select: { id: true, fullName: true } }),
    selfApprovalAllowed(),
    leaveBalance(r.employeeId, r.fromDate.getUTCFullYear()),
  ]);
  const name = (uid: string | null) => users.find((u) => u.id === uid)?.fullName ?? "-";
  const approver = can(actor, "leave:approve");
  const b = balance.find((x) => x.type === r.type);
  return (
    <>
      <DetailHeader
        title={`${r.type} · ${r.employee.fullName}`}
        subtitle={`${r.docNo ?? "-"} · ${fmtDay(r.fromDate)}${r.toDate.getTime() !== r.fromDate.getTime() ? ` – ${fmtDay(r.toDate)}` : ""} · ${fmtNumber(r.days)} วัน`}
        status={<StatusBadge map={REQUEST_STATUS} value={r.status} />}
        actions={
          <DecisionButtons
            kind="leave"
            id={r.id}
            label={`${r.employee.fullName} · ${r.type} ${fmtNumber(r.days)} วัน`}
            canDecide={approver && r.status === "PENDING" && (!mine || selfOk)}
            canCancel={r.status !== "CANCELLED" && r.status !== "REJECTED" && (approver || (mine && r.status === "PENDING"))}
          />
        }
      />
      <DetailBody
        main={
          <Section index={1} title="รายละเอียด">
            <DefinitionGrid
              items={[
                { label: "พนักงาน", value: <Link href={`/employees/${r.employee.id}`} className="hover:text-brand">{r.employee.code} · {r.employee.fullName}</Link> },
                { label: "ประเภท", value: r.type },
                { label: "จำนวน", value: `${fmtNumber(r.days)} วันทำงาน` },
                { label: "ตั้งแต่", value: fmtDay(r.fromDate) },
                { label: "ถึง", value: fmtDay(r.toDate) },
                { label: `ใช้ไปแล้วปี ${r.fromDate.getUTCFullYear() + 543}`, value: b ? `${fmtNumber(b.used)} วัน${b.left != null && b.paidDays > 0 ? ` · สิทธิได้ค่าจ้าง ${b.paidDays} วัน เหลือ ${fmtNumber(b.left)}` : ""}` : "-" },
                { label: "หมายเหตุ", value: r.note ?? "-" },
                { label: "ตามกฎหมาย", value: LEAVE_TYPES.find((t) => t.type === r.type)?.note ?? "-" },
              ]}
            />
          </Section>
        }
        aside={
          <>
            <Section title="ผู้เกี่ยวข้อง">
              <MetaList items={[{ label: "ผู้แจ้ง", value: name(r.requestedById) }, { label: "แจ้งเมื่อ", value: fmtDateTime(r.createdAt) }, { label: "ผู้ตัดสิน", value: name(r.decidedById) }, { label: "เมื่อ", value: r.decidedAt ? fmtDateTime(r.decidedAt) : "-" }]} />
            </Section>
            <Section title="ประวัติ" count={history.length}>
              <MetaList items={history.map((h) => ({ label: fmtDateTime(h.createdAt), value: `${AUDIT_ACTION_LABEL[h.action] ?? h.action} · ${h.actorName ?? "-"}${h.note ? ` · ${h.note}` : ""}` }))} />
            </Section>
          </>
        }
      />
    </>
  );
}
