import { BackdatedBadge } from "@/components/ui/backdated-badge";
import { backdatedDay } from "@/lib/backdated";
import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { Badge, StatusBadge } from "@/components/ui/badge";
import { DataTable } from "@/components/ui/data-table";
import { EmptyState } from "@/components/ui/empty-state";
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
import { requireActor } from "@/lib/auth/current";
import { selfApprovalAllowed } from "@/lib/self-approval";
import { can } from "@/lib/authz";
import { D } from "@/lib/decimal";
import { AppError } from "@/lib/errors";
import {
  dateTimeInput,
  fmtDateTime,
  fmtDay,
  fmtMoney,
  fmtNumber,
} from "@/lib/format";
import { PO_STATUS } from "@/lib/status-labels";
import { getPurchaseOrderDetail } from "@/services/purchasing";
import { PurchaseOrderActions } from "./po-actions";
import { ReceiptDocs } from "./receipt-docs";

export const metadata: Metadata = { title: "รายละเอียดใบสั่งซื้อ" };

export default async function PurchaseOrderDetailPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const actor = await requireActor("po:read");
  const { id } = await params;
  const po = await getPurchaseOrderDetail(id).catch((e) => {
    if (e instanceof AppError && e.status === 404) notFound();
    throw e;
  });
  const n = (uid: string | null) => (uid ? (po.name.get(uid) ?? "-") : "-");
  const selfOk = await selfApprovalAllowed();
  const itemLabel = new Map(po.items.map((i) => [i.id, i.description]));
  const awaiting =
    po.status === "ORDERED" || po.status === "PARTIALLY_RECEIVED";
  const anyReceived = po.items.some((i) => i.receivedQty.gt(0));
  const receivedValue = po.grandTotal.minus(po.outstanding);

  return (
    <>
      <DetailHeader
        printHref={`/print/purchase-orders/${po.id}`}
        title={po.docNo}
        subtitle={po.supplier.name}
        status={
          <span className="flex flex-wrap items-center gap-1.5">
            <StatusBadge map={PO_STATUS} value={po.status} />
            <BackdatedBadge
              show={backdatedDay(po.orderDate, po.createdAt)}
              at={po.orderDate}
              keyedAt={po.createdAt}
            />
          </span>
        }
        stepper={
          <Stepper
            steps={WORKFLOWS.purchaseOrder}
            status={po.status}
            stoppedLabel={PO_STATUS[po.status]?.label}
          />
        }
        alert={
          po.closedShortAt ? (
            <Notice>
              ปิดยอดค้างรับเมื่อ {fmtDateTime(po.closedShortAt)} —
              ส่วนที่ไม่ได้รับไม่นับเป็นยอดรอรับ
            </Notice>
          ) : undefined
        }
        actions={
          <PurchaseOrderActions
            id={po.id}
            now={dateTimeInput(new Date())}
            partlyReceived={anyReceived}
            items={po.items.map((i) => ({
              id: i.id,
              label: i.description,
              unit: i.material && Number(i.unitFactor) !== 1 ? `${i.unitName} (×${fmtNumber(i.unitFactor)} ${i.material.unit.name})` : i.unitName,
              ordered: i.orderedQty.toString(),
              received: i.receivedQty.toString(),
              stocked: !!i.materialId,
              factor: Number(i.unitFactor),
              baseUnit: i.material?.unit.name,
            }))}
            can={{
              edit:
                (po.status === "DRAFT" || po.status === "PENDING_APPROVAL") &&
                can(actor, "po:write"),
              submit: po.status === "DRAFT" && can(actor, "po:write"),
              approve:
                po.status === "PENDING_APPROVAL" &&
                can(actor, "po:approve") &&
                (po.preparedById !== actor.id || selfOk),
              order: po.status === "APPROVED" && can(actor, "po:write"),
              receive: awaiting && can(actor, "po:receive"),
              duplicate: can(actor, "po:write"),
              cancel:
                [
                  "DRAFT",
                  "PENDING_APPROVAL",
                  "APPROVED",
                  "ORDERED",
                  "PARTIALLY_RECEIVED",
                ].includes(po.status) && can(actor, "po:write"),
            }}
          />
        }
      />
      <DetailBody
        main={
          <>
            <Section index={1} title="รายการสินค้า" count={po.items.length} flush>
              <DataTable
                flush
                rows={po.items}
                rowKey={(i) => i.id}
                columns={[
                  {
                    header: "รายการ",
                    className: "min-w-[12rem]",
                    cell: (i) => (
                      <span>
                        <span className="block font-medium">
                          {i.description}
                        </span>
                        {i.material ? (
                          <Link
                            href={`/materials/${i.materialId}`}
                            className="font-mono text-xs text-brand hover:underline"
                          >
                            {i.material.code}
                          </Link>
                        ) : (
                          <span className="text-xs text-muted">
                            ไม่ใช่วัสดุในคลัง
                          </span>
                        )}
                      </span>
                    ),
                  },
                  {
                    header: "สั่ง",
                    align: "right",
                    cell: (i) => (
                      <>
                        {fmtNumber(i.orderedQty)} {i.unitName}
                        {i.material && Number(i.unitFactor) !== 1 && (
                          <span className="block text-xs text-muted">
                            = {fmtNumber(i.orderedQty.times(i.unitFactor))} {i.material.unit.name}
                          </span>
                        )}
                      </>
                    ),
                  },
                  {
                    header: "ราคา/หน่วย",
                    align: "right",
                    cell: (i) => fmtMoney(i.unitPrice),
                    hideBelow: "lg",
                  },
                  {
                    header: "มูลค่า",
                    align: "right",
                    cell: (i) => fmtMoney(i.lineTotal),
                  },
                  {
                    header: "รับแล้ว",
                    align: "right",
                    cell: (i) => fmtNumber(i.receivedQty),
                  },
                  {
                    header: "ค้างรับ",
                    align: "right",
                    cell: (i) => {
                      const left = D(i.orderedQty).minus(i.receivedQty);
                      return left.isZero() ? (
                        <Badge tone="success">ครบ</Badge>
                      ) : (
                        <span className="font-semibold text-warning">
                          {fmtNumber(left)}
                        </span>
                      );
                    },
                  },
                ]}
              />
            </Section>

            <Section
              index={2}
              title="ประวัติการรับสินค้า"
              count={po.receipts.length}
              flush
              collapsible
              defaultOpen={po.receipts.length > 0}
              aside={
                <InfoTip>
                  ค่าใช้จ่ายจัดซื้อนับตามวันที่รับสินค้าแต่ละครั้ง ภาษีและค่าขนส่งปันส่วนตามมูลค่าที่รับ
                </InfoTip>
              }
            >
              <DataTable
                flush
                rows={po.receipts}
                rowKey={(r) => r.id}
                empty={<EmptyState title="ยังไม่มีการรับสินค้า" icon="purchase" />}
                columns={[
                  {
                    header: "เลขที่รับสินค้า",
                    className: "whitespace-nowrap font-mono text-xs",
                    cell: (r) => r.docNo,
                  },
                  {
                    header: "วันเวลารับ",
                    className: "whitespace-nowrap",
                    cell: (r) => fmtDateTime(r.receivedAt),
                  },
                  {
                    header: "รายการ",
                    className: "min-w-[10rem]",
                    cell: (r) => (
                      <span className="text-[13px]">
                        {r.items.map((it) => (
                          <span key={it.id} className="block">
                            {itemLabel.get(it.purchaseOrderItemId)} ×{" "}
                            {fmtNumber(it.receivedQty)}
                          </span>
                        ))}
                      </span>
                    ),
                  },
                  {
                    header: "ใบส่งของ/ใบกำกับ",
                    className: "font-mono text-xs",
                    cell: (r) => r.invoiceNos.join(", ") || "-",
                    hideBelow: "md",
                  },
                  {
                    header: "ผู้รับ",
                    className: "whitespace-nowrap",
                    cell: (r) => n(r.receiverId),
                    hideBelow: "lg",
                  },
                  {
                    header: "มูลค่ารับ",
                    align: "right",
                    cell: (r) => fmtMoney(r.totalValue),
                  },
                ]}
              />
              {po.receipts.length > 0 && (
                <div className="space-y-3 border-t border-line px-5 py-4">
                  <p className="text-sm font-medium">เอกสารประกอบการรับสินค้า</p>
                  {po.receipts.map((r) => (
                    <ReceiptDocs
                      key={r.id}
                      receiptId={r.id}
                      docNo={r.docNo}
                      invoiceNos={r.invoiceNos}
                      canEdit={can(actor, "po:receive")}
                      files={po.receiptFiles(r.id).map((a) => ({
                        id: a.id,
                        fileName: a.fileName,
                        mimeType: a.mimeType,
                        kind: a.kind,
                      }))}
                    />
                  ))}
                </div>
              )}
            </Section>
          </>
        }
        aside={
          <>
            <SideCard title="ยอดเงิน">
              <MetaList
                items={[
                  { label: "รวมหลังส่วนลด", value: fmtMoney(po.subtotal) },
                  { label: "ภาษี", value: fmtMoney(po.taxAmount) },
                  { label: "ค่าขนส่ง", value: fmtMoney(po.shippingCost) },
                  {
                    label: "ยอดรวม",
                    value: (
                      <span className="text-base font-semibold">
                        {fmtMoney(po.grandTotal)}
                      </span>
                    ),
                  },
                  {
                    label: "รับสินค้าแล้ว",
                    value: (
                      <span className="text-success">
                        {fmtMoney(receivedValue)}
                      </span>
                    ),
                  },
                  ...(awaiting
                    ? [
                        {
                          label: "ค้างรับ",
                          value: (
                            <span className="text-warning">
                              {fmtMoney(po.outstanding)}
                            </span>
                          ),
                        },
                      ]
                    : []),
                ]}
              />
            </SideCard>
            <SideCard title="ข้อมูลเอกสาร">
              <MetaList
                items={[
                  { label: "วันที่สั่งซื้อ", value: fmtDay(po.orderDate) },
                  { label: "ผู้จัดทำ", value: n(po.preparedById) },
                  { label: "คาดว่าจะได้รับ", value: fmtDay(po.expectedAt) },
                  { label: "ผู้อนุมัติ", value: n(po.approverId) },
                  {
                    label: "รับสินค้าล่าสุด",
                    value: fmtDateTime(po.lastReceivedAt),
                  },
                  ...(po.note ? [{ label: "หมายเหตุ", value: po.note }] : []),
                ]}
              />
            </SideCard>
            <SideCard title="ประวัติสถานะ">
              <StatusTimeline items={po.history} map={PO_STATUS} name={n} />
            </SideCard>
          </>
        }
      />
    </>
  );
}
