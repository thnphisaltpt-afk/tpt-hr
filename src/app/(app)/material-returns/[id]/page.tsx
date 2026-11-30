import { BackdatedBadge } from "@/components/ui/backdated-badge";
import { backdatedAt } from "@/lib/backdated";
import type { Metadata } from "next";
import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { StatusBadge } from "@/components/ui/badge";
import { DataTable } from "@/components/ui/data-table";
import { InfoTip } from "@/components/ui/info-tip";
import {
  DetailBody,
  DetailHeader,
  MetaList,
  Section,
  SideCard,
} from "@/components/ui/page-header";
import { Stepper, WORKFLOWS } from "@/components/ui/stepper";
import { StatusTimeline } from "@/components/ui/timeline";
import { requireActor } from "@/lib/auth/current";
import { selfApprovalAllowed } from "@/lib/self-approval";
import { can } from "@/lib/authz";
import { AppError } from "@/lib/errors";
import { fmtDateTime, fmtNumber } from "@/lib/format";
import {
  MATERIAL_CONDITION,
  MATERIAL_RETURN_STATUS,
} from "@/lib/status-labels";
import { getMaterialReturnDetail } from "@/services/material-return";
import { MaterialReturnActions } from "./return-actions";

export const metadata: Metadata = { title: "รายละเอียดใบคืนวัสดุ" };

export default async function MaterialReturnDetailPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const actor = await requireActor("return:create");
  const { id } = await params;
  const r = await getMaterialReturnDetail(actor, id).catch((e) => {
    if (e instanceof AppError && e.status === 404) notFound();
    if (e instanceof AppError && e.status === 403) redirect("/forbidden");
    throw e;
  });
  const n = (uid: string | null) => (uid ? (r.name.get(uid) ?? "-") : "-");
  const stockTx = new Map(r.ledger.map((t) => [t.refItemId, t]));
  const canInspect =
    r.status === "SUBMITTED" &&
    can(actor, "return:inspect") &&
    (r.returnerId !== actor.id || (await selfApprovalAllowed()));

  return (
    <>
      <DetailHeader
        printHref={`/print/material-returns/${r.id}`}
        title={r.docNo}
        subtitle={
          r.requisition
            ? `คืนวัสดุเหลือใช้จากใบเบิก ${r.requisition.docNo}`
            : "คืนวัสดุเหลือใช้ (ไม่อ้างอิงใบเบิก)"
        }
        status={
          <span className="flex flex-wrap items-center gap-1.5">
            <StatusBadge map={MATERIAL_RETURN_STATUS} value={r.status} />
            <BackdatedBadge
              show={backdatedAt(r.returnedAt, r.createdAt)}
              at={r.returnedAt}
              keyedAt={r.createdAt}
            />
          </span>
        }
        stepper={
          <Stepper
            steps={WORKFLOWS.materialReturn}
            status={r.status}
            stoppedLabel={MATERIAL_RETURN_STATUS[r.status]?.label}
          />
        }
        actions={
          canInspect && (
            <MaterialReturnActions
              id={r.id}
              items={r.items
                .filter((i) => Number(i.returnQty) > 0)
                .map((i) => ({
                  id: i.id,
                  label: `${i.material.code} · ${i.material.name}`,
                  unit: i.material.unit.name,
                  returnQty: i.returnQty.toString(),
                  condition: i.condition,
                }))}
            />
          )
        }
      />
      <DetailBody
        main={
          <Section
            index={1}
            title="รายการวัสดุ"
            count={r.items.length}
            flush
            aside={
              <InfoTip>
                จำนวนที่ตรวจรับและสภาพ “นำกลับมาใช้ใหม่ได้” เข้าสต็อกของใช้ซ้ำ
                (แยกจากของใหม่ เช่น “ถุงมือหนัง (ใช้ซ้ำ)”) วัสดุที่เสียหายบันทึกไว้แต่ไม่เข้าสต็อก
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
                    <span>
                      <span className="block font-medium">
                        {i.material.name}
                      </span>
                      <span className="font-mono text-xs text-muted">
                        {i.material.code}
                      </span>
                    </span>
                  ),
                },
                {
                  header: "เบิกเดิม",
                  align: "right",
                  cell: (i) => fmtNumber(i.issuedQty),
                  hideBelow: "md",
                },
                {
                  header: "ใช้ไป",
                  align: "right",
                  cell: (i) => fmtNumber(i.usedQty),
                  hideBelow: "lg",
                },
                {
                  header: "นำมาคืน",
                  align: "right",
                  cell: (i) => fmtNumber(i.returnQty),
                },
                {
                  header: "รับจริง",
                  align: "right",
                  cell: (i) => fmtNumber(i.acceptedQty),
                },
                {
                  header: "สภาพ",
                  cell: (i) =>
                    i.condition ? (
                      <StatusBadge
                        map={MATERIAL_CONDITION}
                        value={i.condition}
                      />
                    ) : (
                      "-"
                    ),
                },
                {
                  header: "เข้าสต็อก",
                  align: "right",
                  cell: (i) => {
                    const t = stockTx.get(i.id);
                    return t ? (
                      <span className="whitespace-nowrap font-semibold text-success">
                        +{fmtNumber(t.qtyChange)}
                        {t.materialId !== i.materialId && (
                          <span className="ml-1 text-xs font-normal text-muted">
                            ของใช้ซ้ำ
                          </span>
                        )}
                      </span>
                    ) : (
                      <span className="text-muted">-</span>
                    );
                  },
                },
              ]}
            />
          </Section>
        }
        aside={
          <>
            <SideCard title="ข้อมูลเอกสาร">
              <MetaList
                items={[
                  { label: "ผู้คืน", value: n(r.returnerId) },
                  { label: "วันที่คืน", value: fmtDateTime(r.returnedAt) },
                  {
                    label: "ใบเบิกอ้างอิง",
                    value: r.requisition ? (
                      <Link
                        href={`/requisitions/${r.requisitionId}`}
                        className="font-mono text-brand hover:underline"
                      >
                        {r.requisition.docNo}
                      </Link>
                    ) : (
                      "ไม่อ้างอิงใบเบิก"
                    ),
                  },
                  { label: "ผู้ตรวจรับ", value: n(r.inspectorId) },
                  { label: "วันที่ตรวจรับ", value: fmtDateTime(r.inspectedAt) },
                  ...(r.note ? [{ label: "หมายเหตุ", value: r.note }] : []),
                ]}
              />
            </SideCard>
            <SideCard title="ประวัติสถานะ">
              <StatusTimeline
                items={r.history}
                map={MATERIAL_RETURN_STATUS}
                name={n}
              />
            </SideCard>
          </>
        }
      />
    </>
  );
}
