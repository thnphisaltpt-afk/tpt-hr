import { BackdatedBadge } from "@/components/ui/backdated-badge";
import { backdatedAt } from "@/lib/backdated";
import type { Metadata } from "next";
import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { AttachmentPanel } from "@/components/ui/attachment-uploader";
import { Badge, StatusBadge } from "@/components/ui/badge";
import { DataTable } from "@/components/ui/data-table";
import { DeleteButton } from "@/components/ui/delete-button";
import { EmptyState } from "@/components/ui/empty-state";
import { Icon } from "@/components/ui/icon";
import { InfoTip } from "@/components/ui/info-tip";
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
import { D } from "@/lib/decimal";
import { AppError } from "@/lib/errors";
import {
  dateInput,
  fmtDateTime,
  fmtDay,
  fmtMoney,
  fmtNumber,
  todayInput,
} from "@/lib/format";
import {
  CONDITION,
  EQUIPMENT_STATUS,
  LOAN_STATUS,
  MATERIAL_RETURN_STATUS,
  REQUISITION_STATUS,
  STOCK_TX_TYPE,
  type Tone,
} from "@/lib/status-labels";
import { jobCost } from "@/services/job-cost";
import { openJobOptions } from "@/services/job";
import { getRequisitionDetail } from "@/services/requisition";
import {
  canManageExpenses,
  EXPENSE_KIND_LABEL,
} from "@/services/requisition-expense";
import { ExpenseDialog } from "./expense-dialog";
import { JobPicker } from "@/components/job-picker";
import { RequisitionActions } from "./requisition-actions";

export const metadata: Metadata = { title: "รายละเอียดใบเบิก" };

const KIND_TONE: Record<string, Tone> = {
  ADVANCE: "info",
  EMERGENCY: "warning",
};
/** Equipment statuses in the merged timeline carry an "อุปกรณ์:" prefix so the two parts read apart. */
const TIMELINE_MAP = {
  ...REQUISITION_STATUS,
  ...Object.fromEntries(
    Object.entries(LOAN_STATUS).map(([k, v]) => [
      `loan:${k}`,
      { ...v, label: `อุปกรณ์: ${v.label}` },
    ]),
  ),
};

export default async function RequisitionDetailPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const actor = await requireActor();
  const { id } = await params;
  const r = await getRequisitionDetail(actor, id).catch((e) => {
    if (e instanceof AppError && e.status === 404) notFound();
    if (e instanceof AppError && e.status === 403) redirect("/forbidden");
    throw e;
  });
  const [cost, openJobs] = await Promise.all([jobCost(r.id), openJobOptions()]);
  const n = (uid: string | null) => (uid ? (r.name.get(uid) ?? "-") : "-");
  const isOwner = r.requesterId === actor.id;
  const selfOk = await selfApprovalAllowed();
  const pendingEdit = r.status === "DRAFT" || r.status === "PENDING_APPROVAL";
  const materialsIssued = r.items.some((i) => i.issuedQty.gt(0));
  const loan = r.loan;
  const loanOut = loan ? loan.items.filter((i) => i.isOut).length : 0;
  const overdue = loan?.displayStatus === "OVERDUE";
  const handedOver =
    !!loan &&
    ["ON_LOAN", "PARTIALLY_RETURNED", "RETURNED"].includes(loan.status);
  const open = ["APPROVED", "PARTIALLY_ISSUED", "ISSUED"].includes(r.status);
  const manageBills = open && canManageExpenses(actor, r);
  const repairFor = new Map(r.repairs.map((x) => [x.sourceLoanItemId, x]));
  const filesOf = (expenseId: string) =>
    r.billFiles.filter((f) => f.refId === expenseId);
  // Equipment hand-over/return steps from the loan; request-side steps are already on the requisition's own history
  // (documents converted from old loans have only the loan's history, so all of it is shown).
  const loanSteps =
    r.history.length > 1
      ? r.loanHistory.filter((h) =>
          ["ON_LOAN", "PARTIALLY_RETURNED", "RETURNED"].includes(h.toStatus),
        )
      : r.loanHistory;
  const timeline = [
    ...r.history,
    ...loanSteps.map((h) => ({ ...h, toStatus: `loan:${h.toStatus}` })),
  ].sort((a, b) => a.createdAt.getTime() - b.createdAt.getTime());
  let index = 0;

  return (
    <>
      <DetailHeader
        printHref={`/print/requisitions/${r.id}`}
        title={r.docNo}
        subtitle={r.purpose}
        status={
          <span className="flex flex-wrap items-center gap-1.5">
            <StatusBadge map={REQUISITION_STATUS} value={r.status} />
            <BackdatedBadge
              show={backdatedAt(r.requestedAt, r.createdAt)}
              at={r.requestedAt}
              keyedAt={r.createdAt}
            />
            {loan && handedOver && (
              <Badge tone={LOAN_STATUS[loan.displayStatus]?.tone ?? "neutral"}>
                อุปกรณ์: {LOAN_STATUS[loan.displayStatus]?.label}
              </Badge>
            )}
          </span>
        }
        stepper={
          <Stepper
            steps={WORKFLOWS.requisition}
            status={r.status}
            stoppedLabel={REQUISITION_STATUS[r.status]?.label}
          />
        }
        alert={
          overdue ? (
            <Notice tone="danger">
              เกินกำหนดคืนอุปกรณ์แล้ว ยังไม่ได้คืน {loanOut} รายการ (กำหนดคืน{" "}
              {fmtDateTime(loan!.dueAt)})
            </Notice>
          ) : undefined
        }
        actions={
          <RequisitionActions
            id={r.id}
            items={r.items.map((i) => ({
              id: i.id,
              label: `${i.material.code} · ${i.material.name}`,
              unit: i.material.unit.name,
              requested: i.requestedQty.toString(),
              approved: i.approvedQty?.toString() ?? null,
              issued: i.issuedQty.toString(),
              onHand: i.material.quantityOnHand.toString(),
            }))}
            loan={
              loan
                ? {
                    id: loan.id,
                    items: loan.items.map((i) => ({
                      id: i.id,
                      label: `${i.equipment.code} · ${i.equipment.name}`,
                      conditionBefore: i.conditionBefore,
                    })),
                  }
                : null
            }
            can={{
              edit:
                pendingEdit && (isOwner || can(actor, "requisition:approve")),
              submit:
                r.status === "DRAFT" &&
                (isOwner || can(actor, "requisition:approve")),
              approve:
                r.status === "PENDING_APPROVAL" &&
                can(actor, "requisition:approve") &&
                (!loan || can(actor, "loan:approve")) &&
                (!isOwner || selfOk),
              cancel:
                ["DRAFT", "PENDING_APPROVAL", "APPROVED"].includes(r.status) &&
                (isOwner || can(actor, "requisition:approve")) &&
                !materialsIssued &&
                !handedOver &&
                r.expenses.length === 0,
              issue:
                (r.status === "APPROVED" || r.status === "PARTIALLY_ISSUED") &&
                can(actor, "stock:issue") &&
                r.items.some((i) => D(i.approvedQty ?? 0).gt(i.issuedQty)),
              issueEquipment:
                !!loan &&
                loan.status === "APPROVED" &&
                can(actor, "loan:handle"),
              returnEquipment:
                !!loan &&
                (loan.status === "ON_LOAN" ||
                  loan.status === "PARTIALLY_RETURNED") &&
                can(actor, "loan:handle"),
              createReturn:
                materialsIssued &&
                can(actor, "return:create") &&
                (isOwner || can(actor, "return:inspect")),
              duplicate: can(actor, "requisition:create") && r.items.length > 0,
            }}
          />
        }
      />
      <DetailBody
        main={
          <>
            {r.items.length > 0 && (
              <Section
                index={++index}
                title="วัสดุที่เบิก"
                count={r.items.length}
                flush
                aside={
                  <InfoTip>
                    สต็อกถูกตัดเฉพาะจำนวน “จ่ายแล้ว” การอนุมัติยังไม่ตัดสต็อก
                  </InfoTip>
                }
              >
                <DataTable
                  flush
                  rows={r.items}
                  rowKey={(i) => i.id}
                  columns={[
                    {
                      header: "วัสดุ",
                      className: "min-w-[12rem]",
                      cell: (i) => (
                        <Link
                          href={`/materials/${i.materialId}`}
                          className="hover:text-brand"
                        >
                          <span className="block font-medium">
                            {i.material.name}
                          </span>
                          <span className="font-mono text-xs text-muted">
                            {i.material.code}
                          </span>
                        </Link>
                      ),
                    },
                    {
                      header: "ขอ",
                      align: "right",
                      cell: (i) => fmtNumber(i.requestedQty),
                    },
                    {
                      header: "อนุมัติ",
                      align: "right",
                      cell: (i) => fmtNumber(i.approvedQty),
                    },
                    {
                      header: "จ่ายแล้ว",
                      align: "right",
                      cell: (i) => {
                        const done =
                          i.approvedQty && D(i.issuedQty).gte(i.approvedQty);
                        return (
                          <span
                            className={
                              done
                                ? "font-semibold text-success"
                                : i.issuedQty.gt(0)
                                  ? "font-semibold text-warning"
                                  : undefined
                            }
                          >
                            {fmtNumber(i.issuedQty)}
                          </span>
                        );
                      },
                    },
                    {
                      header: "รับคืน",
                      align: "right",
                      cell: (i) => fmtNumber(i.returnedQty),
                      hideBelow: "lg",
                    },
                    {
                      header: "หน่วย",
                      cell: (i) => (
                        <span className="text-muted">
                          {i.material.unit.name}
                        </span>
                      ),
                      hideBelow: "md",
                    },
                  ]}
                />
              </Section>
            )}

            {loan && (
              <Section
                index={++index}
                title="อุปกรณ์ที่ยืม"
                count={loan.items.length}
                flush
                aside={
                  <span className="flex items-center gap-1.5 text-xs text-muted">
                    <Icon name="clock" size={14} />
                    กำหนดคืน{" "}
                    <span
                      className={
                        overdue
                          ? "font-semibold text-danger"
                          : "font-medium text-fg"
                      }
                    >
                      {fmtDateTime(loan.dueAt)}
                    </span>
                  </span>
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
                      cell: (i) =>
                        handedOver ? (
                          <StatusBadge
                            map={CONDITION}
                            value={i.conditionBefore}
                          />
                        ) : (
                          <span className="text-muted">-</span>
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
            )}

            <Section
              index={++index}
              title="ค่าใช้จ่ายของงาน (สำรองจ่าย / ซื้อฉุกเฉิน)"
              count={r.expenses.length}
              flush
              aside={
                manageBills ? (
                  <ExpenseDialog
                    requisitionId={r.id}
                    today={todayInput()}
                    initial={{
                      kind: "",
                      paidAt: todayInput(),
                      billNo: "",
                      vendor: "",
                      description: "",
                      amount: "",
                      note: "",
                    }}
                  />
                ) : undefined
              }
            >
              {r.expenses.length === 0 ? (
                <EmptyState
                  icon="expense"
                  title="ยังไม่มีบิลค่าใช้จ่าย"
                  description={
                    open
                      ? "บันทึกบิลสำรองจ่ายหรือซื้อฉุกเฉินของงานนี้ พร้อมรูปบิล"
                      : "บันทึกบิลได้เมื่อใบเบิกได้รับอนุมัติแล้ว"
                  }
                />
              ) : (
                <ul className="divide-y divide-line/70">
                  {r.expenses.map((e) => (
                    <li
                      key={e.id}
                      className="flex flex-col gap-3 px-5 py-4 sm:flex-row sm:items-start"
                    >
                      <div className="min-w-0 flex-1">
                        <p className="flex flex-wrap items-center gap-2">
                          <Badge tone={KIND_TONE[e.kind]}>
                            {EXPENSE_KIND_LABEL[e.kind]}
                          </Badge>
                          <span className="font-medium text-fg">
                            {e.description}
                          </span>
                        </p>
                        <p className="mt-1 flex flex-wrap gap-x-3 gap-y-0.5 text-xs text-muted">
                          <span>จ่ายวันที่ {fmtDay(e.paidAt)}</span>
                          {e.billNo && (
                            <span className="font-mono">บิล {e.billNo}</span>
                          )}
                          {e.vendor && <span>{e.vendor}</span>}
                          <span>บันทึกโดย {n(e.createdById)}</span>
                        </p>
                        {e.note && (
                          <p className="mt-1 text-xs text-muted">{e.note}</p>
                        )}
                        <div className="mt-2.5">
                          <AttachmentPanel
                            compact
                            module="requisition_expense"
                            refId={e.id}
                            canEdit={manageBills}
                            kinds={[{ value: "bill", label: "รูปบิล" }]}
                            items={filesOf(e.id).map((a) => ({
                              id: a.id,
                              fileName: a.fileName,
                              mimeType: a.mimeType,
                              kind: a.kind,
                            }))}
                          />
                        </div>
                      </div>
                      <div className="flex shrink-0 flex-row items-center justify-between gap-2 sm:flex-col sm:items-end">
                        <p className="text-lg font-bold tabular-nums text-fg">
                          {fmtMoney(e.amount)}{" "}
                          <span className="text-xs font-normal text-muted">
                            บาท
                          </span>
                        </p>
                        {manageBills && (
                          <span className="no-print flex items-center gap-1">
                            <ExpenseDialog
                              requisitionId={r.id}
                              today={todayInput()}
                              initial={{
                                id: e.id,
                                kind: e.kind,
                                paidAt: dateInput(e.paidAt) ?? "",
                                billNo: e.billNo ?? "",
                                vendor: e.vendor ?? "",
                                description: e.description,
                                amount: e.amount.toString(),
                                note: e.note ?? "",
                              }}
                            />
                            <DeleteButton
                              endpoint={`/api/requisition-expenses/${e.id}`}
                              name={`บิล ${e.description}`}
                              description="ลบบิลนี้และรูปบิลที่แนบ ค่าใช้จ่ายของงานและของเดือนจะลดลงตามจำนวนเงินของบิล"
                            />
                          </span>
                        )}
                      </div>
                    </li>
                  ))}
                  <li className="flex items-center justify-between bg-surface/70 px-5 py-3 text-sm">
                    <span className="font-semibold text-fg">รวมบิลค่าใช้จ่าย</span>
                    <span className="font-bold tabular-nums text-fg">
                      {fmtMoney(cost.advance.plus(cost.emergency))} บาท
                    </span>
                  </li>
                </ul>
              )}
            </Section>

            {r.items.length > 0 && (
              <Section
                index={++index}
                title="การจ่ายวัสดุและธุรกรรมสต็อก"
                count={r.ledger.length}
                flush
                collapsible
                defaultOpen={r.ledger.length > 0}
              >
                <DataTable
                  flush
                  rows={r.ledger}
                  rowKey={(t) => t.id}
                  empty={<EmptyState title="ยังไม่มีการจ่ายวัสดุ" icon="materials" />}
                  columns={[
                    {
                      header: "วันเวลา",
                      className: "whitespace-nowrap",
                      cell: (t) => fmtDateTime(t.occurredAt),
                    },
                    {
                      header: "วัสดุ",
                      className: "whitespace-nowrap font-mono text-xs",
                      cell: (t) => t.material.code,
                    },
                    {
                      header: "ประเภท",
                      cell: (t) => (
                        <StatusBadge map={STOCK_TX_TYPE} value={t.type} />
                      ),
                    },
                    {
                      header: "จำนวน",
                      align: "right",
                      cell: (t) => fmtNumber(t.qtyChange),
                    },
                    {
                      header: "ราคา/หน่วย",
                      align: "right",
                      cell: (t) => (t.unitCost ? fmtMoney(t.unitCost) : "-"),
                      hideBelow: "lg",
                    },
                    {
                      header: "ผู้จ่าย",
                      className: "whitespace-nowrap",
                      cell: (t) => n(t.performedById),
                      hideBelow: "md",
                    },
                    {
                      header: "เลขที่ธุรกรรม",
                      className:
                        "whitespace-nowrap font-mono text-xs text-muted",
                      cell: (t) => t.txNo,
                      hideBelow: "xl",
                    },
                  ]}
                />
              </Section>
            )}

            {r.returns.length > 0 && (
              <Section
                index={++index}
                title="ใบคืนวัสดุเหลือใช้"
                count={r.returns.length}
              >
                <ul className="space-y-2 text-sm">
                  {r.returns.map((ret) => (
                    <li
                      key={ret.id}
                      className="flex flex-wrap items-center gap-3"
                    >
                      <Link
                        href={`/material-returns/${ret.id}`}
                        className="font-mono font-medium text-brand hover:underline"
                      >
                        {ret.docNo}
                      </Link>
                      <span className="text-muted">
                        {fmtDateTime(ret.returnedAt)}
                      </span>
                      <StatusBadge
                        map={MATERIAL_RETURN_STATUS}
                        value={ret.status}
                      />
                    </li>
                  ))}
                </ul>
              </Section>
            )}

            {loan && handedOver && (
              <Section
                index={++index}
                title="รูปภาพและเอกสารประกอบการรับคืนอุปกรณ์"
                collapsible
                defaultOpen={r.loanFiles.length > 0}
                count={r.loanFiles.length}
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
                  items={r.loanFiles.map((a) => ({
                    id: a.id,
                    fileName: a.fileName,
                    mimeType: a.mimeType,
                    kind: a.kind,
                  }))}
                />
              </Section>
            )}
          </>
        }
        aside={
          <>
            <SideCard title="งาน">
              {r.job ? (
                <p className="mb-3 text-sm">
                  {can(actor, "requisition:read_all") ? (
                    <Link
                      href={`/jobs/${r.job.id}`}
                      className="font-mono text-brand hover:underline"
                    >
                      {r.job.docNo}
                    </Link>
                  ) : (
                    <span className="font-mono">{r.job.docNo}</span>
                  )}{" "}
                  {r.job.name}
                  {r.job.status === "CLOSED" && (
                    <Badge className="ml-1.5">ปิดงานแล้ว</Badge>
                  )}
                </p>
              ) : (
                <p className="mb-3 text-sm text-muted">ใบเบิกนี้ยังไม่อยู่ในงานใด</p>
              )}
              {(isOwner || can(actor, "requisition:approve")) &&
                (r.job?.status !== "CLOSED" ||
                  can(actor, "requisition:approve")) && (
                  <JobPicker
                    endpoint={`/api/requisitions/${r.id}/job`}
                    current={r.job?.id ?? ""}
                    jobs={
                      r.job && !openJobs.some((j) => j.id === r.job!.id)
                        ? [r.job, ...openJobs]
                        : openJobs
                    }
                  />
                )}
              <p className="mt-2 text-[11.5px] leading-relaxed text-muted">
                งานหนึ่งรวมได้หลายใบเบิก ค่าใช้จ่ายของทุกใบรวมอยู่ในหน้าสรุปงาน
              </p>
            </SideCard>
            <SideCard title="ค่าใช้จ่ายของใบเบิกนี้">
              <dl className="space-y-2 text-sm">
                {[
                  { label: "วัสดุที่จ่าย", value: cost.materials, sign: "" },
                  { label: "หัก วัสดุที่คืนเข้าคลัง", value: cost.returned, sign: "−" },
                  { label: "สำรองจ่าย", value: cost.advance, sign: "+" },
                  { label: "ซื้อฉุกเฉิน", value: cost.emergency, sign: "+" },
                ].map((row) => (
                  <div
                    key={row.label}
                    className="flex items-baseline justify-between gap-3"
                  >
                    <dt className="text-muted">{row.label}</dt>
                    <dd
                      className={
                        row.sign === "−" && !row.value.isZero()
                          ? "tabular-nums text-success"
                          : "tabular-nums text-fg"
                      }
                    >
                      {row.sign && !row.value.isZero() ? `${row.sign} ` : ""}
                      {fmtMoney(row.value)}
                    </dd>
                  </div>
                ))}
                <div className="flex items-baseline justify-between gap-3 border-t border-line pt-2.5">
                  <dt className="font-semibold text-fg">รวมค่าใช้จ่ายใบเบิกนี้</dt>
                  <dd className="text-xl font-bold text-brand">
                    {fmtMoney(cost.total)}{" "}
                    <span className="text-xs font-normal text-muted">บาท</span>
                  </dd>
                </div>
              </dl>
              <p className="mt-3 text-[11.5px] leading-relaxed text-muted">
                วัสดุคิดตามราคาต่อหน่วย ณ วันที่จ่าย ·
                ค่าใช้จ่ายประจำเดือนนับเฉพาะบิลสำรองจ่าย/ซื้อฉุกเฉิน (วัสดุนับไปแล้วตอนจัดซื้อ)
              </p>
            </SideCard>
            <SideCard title="ข้อมูลเอกสาร">
              <MetaList
                items={[
                  { label: "ผู้ขอเบิก", value: n(r.requesterId) },
                  { label: "วันที่ขอ", value: fmtDateTime(r.requestedAt) },
                  { label: "ผู้อนุมัติ", value: n(r.approverId) },
                  { label: "วันที่อนุมัติ", value: fmtDateTime(r.approvedAt) },
                  ...(loan
                    ? [
                        {
                          label: "วันที่จ่ายอุปกรณ์",
                          value: fmtDateTime(loan.loanedAt),
                        },
                        { label: "ผู้จ่ายอุปกรณ์", value: n(loan.issuerId) },
                        {
                          label: "คืนอุปกรณ์ครบเมื่อ",
                          value: fmtDateTime(loan.returnedAt),
                        },
                      ]
                    : []),
                  ...(r.note ? [{ label: "หมายเหตุ", value: r.note }] : []),
                ]}
              />
            </SideCard>
            <SideCard title="ประวัติสถานะ">
              <StatusTimeline items={timeline} map={TIMELINE_MAP} name={n} />
            </SideCard>
          </>
        }
      />
    </>
  );
}
