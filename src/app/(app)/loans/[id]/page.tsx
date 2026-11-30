import type { Metadata } from "next";
import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { StatusBadge } from "@/components/ui/badge";
import { AttachmentPanel } from "@/components/ui/attachment-uploader";
import { DataTable } from "@/components/ui/data-table";
import {
  DetailBody,
  DetailHeader,
  MetaList,
  Notice,
  Section,
  SideCard,
} from "@/components/ui/page-header";
import { Stepper, WORKFLOWS } from "@/components/ui/stepper";
import { StatusTimeline } from "@/components/ui/timeline";
import { Thumb } from "@/components/ui/thumb";
import { requireActor } from "@/lib/auth/current";
import { selfApprovalAllowed } from "@/lib/self-approval";
import { can } from "@/lib/authz";
import { prisma } from "@/lib/db";
import { AppError } from "@/lib/errors";
import { fmtDateTime } from "@/lib/format";
import { CONDITION, EQUIPMENT_STATUS, LOAN_STATUS } from "@/lib/status-labels";
import { getLoanDetail } from "@/services/loan";
import { LoanActions } from "./loan-actions";

export const metadata: Metadata = { title: "รายละเอียดใบยืม" };

export default async function LoanDetailPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const actor = await requireActor("loan:create");
  const { id } = await params;
  // A loan is the equipment part of a requisition: show the whole document.
  const owner = await prisma.requisition.findUnique({
    where: { loanId: id },
    select: { id: true },
  });
  if (owner) redirect(`/requisitions/${owner.id}`);
  const loan = await getLoanDetail(actor, id).catch((e) => {
    if (e instanceof AppError && e.status === 404) notFound();
    if (e instanceof AppError && e.status === 403) redirect("/forbidden");
    throw e;
  });
  const n = (uid: string | null) => (uid ? (loan.name.get(uid) ?? "-") : "-");
  const repairFor = new Map(loan.repairs.map((r) => [r.sourceLoanItemId, r]));
  const out = loan.items.filter((i) => i.isOut).length;
  const isOwner = loan.borrowerId === actor.id;
  const selfOk = await selfApprovalAllowed();

  const overdue = loan.displayStatus === "OVERDUE";

  return (
    <>
      <DetailHeader
        printHref={`/print/loans/${loan.id}`}
        title={loan.docNo}
        subtitle={`${n(loan.borrowerId)} · ${loan.purpose}`}
        status={<StatusBadge map={LOAN_STATUS} value={loan.displayStatus} />}
        stepper={
          <Stepper
            steps={WORKFLOWS.loan}
            status={loan.status}
            stoppedLabel={LOAN_STATUS[loan.status]?.label}
          />
        }
        alert={
          overdue ? (
            <Notice tone="danger">
              เกินกำหนดคืนแล้ว ยังมีอุปกรณ์ที่ไม่ได้คืน {out} รายการ
            </Notice>
          ) : undefined
        }
        actions={
          <LoanActions
            id={loan.id}
            items={loan.items.map((i) => ({
              id: i.id,
              label: `${i.equipment.code} · ${i.equipment.name}`,
              conditionBefore: i.conditionBefore,
            }))}
            can={{
              edit:
                (loan.status === "DRAFT" ||
                  loan.status === "PENDING_APPROVAL") &&
                (isOwner || can(actor, "loan:approve")),
              submit:
                loan.status === "DRAFT" &&
                (isOwner || can(actor, "loan:approve")),
              approve:
                loan.status === "PENDING_APPROVAL" &&
                can(actor, "loan:approve") &&
                (!isOwner || selfOk),
              cancel:
                ["DRAFT", "PENDING_APPROVAL", "APPROVED"].includes(
                  loan.status,
                ) &&
                (isOwner ||
                  can(actor, "loan:approve") ||
                  can(actor, "loan:handle")),
              issue: loan.status === "APPROVED" && can(actor, "loan:handle"),
              return:
                (loan.status === "ON_LOAN" ||
                  loan.status === "PARTIALLY_RETURNED") &&
                can(actor, "loan:handle"),
            }}
          />
        }
      />
      <DetailBody
        main={
          <>
            <Section
              index={1}
              title="รายการอุปกรณ์"
              count={loan.items.length}
              flush
              aside={
                out && loan.status !== "APPROVED" ? (
                  <span className="text-sm text-warning">ยังไม่คืน {out}</span>
                ) : undefined
              }
            >
              <DataTable
                flush
                rows={loan.items}
                rowKey={(i) => i.id}
                columns={[
                  {
                    header: "",
                    cell: (i) => (
                      <Thumb
                        attachmentId={i.equipment.images[0]?.attachmentId}
                        alt={i.equipment.name}
                        size={36}
                      />
                    ),
                    hideBelow: "sm",
                  },
                  {
                    header: "อุปกรณ์",
                    className: "min-w-[12rem]",
                    cell: (i) => (
                      <span>
                        <Link
                          href={`/equipment/${i.equipmentId}`}
                          className="block font-medium hover:text-brand hover:underline"
                        >
                          {i.equipment.name}
                        </Link>
                        <span className="font-mono text-xs text-muted">
                          {i.equipment.code}
                        </span>
                      </span>
                    ),
                  },
                  {
                    header: "สภาพก่อนยืม",
                    cell: (i) => (
                      <StatusBadge map={CONDITION} value={i.conditionBefore} />
                    ),
                    hideBelow: "md",
                  },
                  {
                    header: "การคืน",
                    cell: (i) =>
                      i.returnedAt ? (
                        <span className="text-sm">
                          <StatusBadge
                            map={CONDITION}
                            value={i.conditionAfter ?? ""}
                          />
                          <span className="mt-0.5 block text-xs text-muted">
                            {fmtDateTime(i.returnedAt)} · {n(i.receiverId)}
                          </span>
                          {i.returnNote && (
                            <span className="block text-xs text-muted">
                              {i.returnNote}
                            </span>
                          )}
                          {repairFor.get(i.id) && (
                            <Link
                              href={`/maintenance/${repairFor.get(i.id)!.id}`}
                              className="block text-xs text-brand hover:underline"
                            >
                              ใบแจ้งซ่อม {repairFor.get(i.id)!.docNo}
                            </Link>
                          )}
                        </span>
                      ) : i.isOut ? (
                        <span className="text-sm font-medium text-warning">
                          ยังไม่คืน
                        </span>
                      ) : (
                        <span className="text-sm text-muted">ยังไม่ได้จ่าย</span>
                      ),
                  },
                  {
                    header: "สถานะอุปกรณ์",
                    cell: (i) => (
                      <StatusBadge
                        map={EQUIPMENT_STATUS}
                        value={i.equipment.status}
                      />
                    ),
                    hideBelow: "lg",
                  },
                ]}
              />
            </Section>

            <Section
              index={2}
              title="รูปภาพและเอกสารประกอบการรับคืน"
              collapsible
              defaultOpen={loan.attachments.length > 0}
              count={loan.attachments.length}
            >
              <AttachmentPanel
                module="loan"
                refId={loan.id}
                canEdit={can(actor, "loan:handle")}
                kinds={[
                  {
                    value: "return",
                    label: "รูปภาพสภาพอุปกรณ์",
                    imagesOnly: true,
                  },
                  { value: "document", label: "เอกสาร" },
                ]}
                items={loan.attachments.map((a) => ({
                  id: a.id,
                  fileName: a.fileName,
                  mimeType: a.mimeType,
                  kind: a.kind,
                }))}
              />
            </Section>
          </>
        }
        aside={
          <>
            <SideCard title="กำหนดเวลา">
              <MetaList
                items={[
                  { label: "วันที่ขอยืม", value: fmtDateTime(loan.createdAt) },
                  { label: "วันที่ยืม", value: fmtDateTime(loan.loanedAt) },
                  {
                    label: "กำหนดคืน",
                    value: (
                      <span
                        className={
                          overdue ? "font-semibold text-danger" : undefined
                        }
                      >
                        {fmtDateTime(loan.dueAt)}
                      </span>
                    ),
                  },
                  { label: "คืนครบเมื่อ", value: fmtDateTime(loan.returnedAt) },
                ]}
              />
            </SideCard>
            <SideCard title="ข้อมูลเอกสาร">
              <MetaList
                items={[
                  { label: "ผู้ยืม", value: n(loan.borrowerId) },
                  { label: "วัตถุประสงค์", value: loan.purpose },
                  { label: "ผู้อนุมัติ", value: n(loan.approverId) },
                  { label: "วันที่พิจารณา", value: fmtDateTime(loan.approvedAt) },
                  { label: "ผู้จ่ายอุปกรณ์", value: n(loan.issuerId) },
                  ...(loan.note
                    ? [{ label: "หมายเหตุ", value: loan.note }]
                    : []),
                ]}
              />
            </SideCard>
            <SideCard title="ประวัติสถานะ">
              <StatusTimeline items={loan.history} map={LOAN_STATUS} name={n} />
            </SideCard>
          </>
        }
      />
    </>
  );
}
