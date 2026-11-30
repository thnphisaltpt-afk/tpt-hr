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
import { fmtDateTime, fmtDay, fmtMoney, fmtNumber } from "@/lib/format";
import { REQUEST_STATUS } from "@/lib/request-status";
import { selfApprovalAllowed } from "@/lib/self-approval";
import { AUDIT_ACTION_LABEL } from "@/services/audit-log";
import { otFigures } from "@/services/requests";

export const metadata: Metadata = { title: "คำขอ OT" };
const MODE = { UNITS: "ตามระเบียบบริษัท (แรง × ค่าแรง/วัน)", MULTIPLIER: "ชั่วโมง × ค่าแรง/ชม. × เท่า", FIXED: "เหมาจ่าย" } as const;

export default async function OtDetail({ params }: { params: Promise<{ id: string }> }) {
  const actor = await requireActor("ot:request");
  const { id } = await params;
  const r = await prisma.otRequest.findUnique({ where: { id }, include: { employee: { select: { id: true, code: true, fullName: true, userId: true, payType: true, payRate: true } } } });
  if (!r) notFound();
  const mine = r.requestedById === actor.id || r.employee.userId === actor.id;
  if (!mine && !can(actor, "ot:read_all")) throw forbidden("ดูคำขอ OT นี้");
  const showPay = can(actor, "payroll:read") || r.employee.userId === actor.id;
  const [[f], history, users, selfOk] = await Promise.all([
    otFigures([r], showPay),
    prisma.auditLog.findMany({ where: { module: "ot", refId: id }, orderBy: { createdAt: "asc" } }),
    prisma.user.findMany({ where: { id: { in: [r.requestedById, r.decidedById].filter((x): x is string => !!x) } }, select: { id: true, fullName: true } }),
    selfApprovalAllowed(),
  ]);
  const name = (uid: string | null) => users.find((u) => u.id === uid)?.fullName ?? "-";
  const approver = can(actor, "ot:approve");
  return (
    <>
      <DetailHeader
        title={`OT · ${r.employee.fullName}`}
        subtitle={`${r.docNo ?? "-"} · ${fmtDay(r.workDate)} ${r.startTime}–${r.endTime}`}
        status={<StatusBadge map={REQUEST_STATUS} value={r.status} />}
        actions={
          <DecisionButtons
            kind="ot"
            id={r.id}
            label={`${r.employee.fullName} · ${fmtDay(r.workDate)} ${r.startTime}–${r.endTime}`}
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
                { label: "วันที่", value: `${fmtDay(r.workDate)}${f.dayOff ? " (วันหยุด)" : ""}` },
                { label: "เวลา", value: `${r.startTime}–${r.endTime} น.` },
                { label: "ชั่วโมง", value: `${fmtNumber(r.hours, 2)} ชม.` },
                { label: "แรง (ตามระเบียบ)", value: `${fmtNumber(f.units, 2)} แรง` },
                { label: "วิธีคิดเงิน", value: `${MODE[r.payMode]}${r.multiplier ? ` ${fmtNumber(r.multiplier)} เท่า` : ""}` },
                ...(f.amount != null ? [{ label: "เงิน OT", value: `${fmtMoney(f.amount)} บาท` }] : []),
                { label: "งานที่ไหน", value: r.location ?? "-" },
                { label: "เหตุผล", value: r.reason ?? "-" },
                { label: "ผู้สั่งงาน", value: r.orderedBy ?? "-" },
                ...(r.decisionNote ? [{ label: "หมายเหตุผู้อนุมัติ", value: r.decisionNote }] : []),
              ]}
            />
          </Section>
        }
        aside={
          <>
            <Section title="ผู้เกี่ยวข้อง">
              <MetaList items={[{ label: "ผู้ขอ", value: name(r.requestedById) }, { label: "ขอเมื่อ", value: fmtDateTime(r.createdAt) }, { label: "ผู้ตัดสิน", value: name(r.decidedById) }, { label: "เมื่อ", value: r.decidedAt ? fmtDateTime(r.decidedAt) : "-" }]} />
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
