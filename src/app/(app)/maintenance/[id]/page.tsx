import { BackdatedBadge } from "@/components/ui/backdated-badge";
import { backdatedAt } from "@/lib/backdated";
import type { Metadata } from "next";
import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { AppError } from "@/lib/errors";
import { StatusBadge } from "@/components/ui/badge";
import { AttachmentPanel } from "@/components/ui/attachment-uploader";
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
import { can } from "@/lib/authz";
import { fmtDateTime, fmtMoney } from "@/lib/format";
import { usersWithPermission } from "@/lib/options";
import {
  EQUIPMENT_STATUS,
  MAINTENANCE_STATUS,
  URGENCY,
} from "@/lib/status-labels";
import {
  canTakeParts,
  getMaintenanceDetail,
  isClosed,
} from "@/services/maintenance";
import { prisma } from "@/lib/db";
import { repairTarget } from "@/lib/repair-target";
import { CostEditor, StatusActions, WorkForm } from "./maintenance-client";

export const metadata: Metadata = { title: "รายละเอียดงานซ่อม" };

export default async function MaintenanceDetailPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const actor = await requireActor("maintenance:create");
  const { id } = await params;
  const m = await getMaintenanceDetail(actor, id).catch((e) => {
    if (e instanceof AppError && e.status === 404) notFound();
    if (e instanceof AppError && e.status === 403) redirect("/forbidden");
    throw e;
  });
  const closed = isClosed(m.status);
  const canWork = can(actor, "maintenance:work");
  const canEditCosts =
    m.status !== "CANCELLED" &&
    (closed ? can(actor, "maintenance:approve") : canWork);
  const technicians = canWork
    ? await usersWithPermission("maintenance:work")
    : [];
  const target = repairTarget(m);
  const canUseStock = canEditCosts && canTakeParts(actor);
  const [stockMaterials, openJobs] = await Promise.all([
    canUseStock
      ? prisma.material.findMany({
          where: { status: "ACTIVE" },
          orderBy: { code: "asc" },
          select: {
            id: true,
            code: true,
            name: true,
            quantityOnHand: true,
            unitPrice: true,
            unit: { select: { name: true } },
          },
        })
      : [],
    canWork && !closed
      ? prisma.job.findMany({
          where: { status: "OPEN" },
          orderBy: { startDate: "desc" },
          select: { id: true, docNo: true, name: true },
        })
      : [],
  ]);

  const n = (uid: string | null) => (uid ? (m.name.get(uid) ?? "-") : "ระบบ");

  return (
    <>
      <DetailHeader
        printHref={`/print/maintenance/${m.id}`}
        title={m.docNo}
        subtitle={`${target.kind === "vehicle" ? "รถ " : ""}${target.code} · ${target.name}${m.job ? ` · งาน ${m.job.docNo}` : ""}`}
        status={
          <>
            <StatusBadge map={MAINTENANCE_STATUS} value={m.status} />
            <StatusBadge map={URGENCY} value={m.urgency} />
            <BackdatedBadge
              show={backdatedAt(m.reportedAt, m.createdAt)}
              at={m.reportedAt}
              keyedAt={m.createdAt}
            />
          </>
        }
        stepper={
          <Stepper
            steps={WORKFLOWS.maintenance}
            status={m.status}
            stoppedLabel={MAINTENANCE_STATUS[m.status]?.label}
          />
        }
        actions={
          <StatusActions
            id={m.id}
            status={m.status}
            transitions={m.transitions}
            hasDetail={!!m.repairDetail?.trim()}
          />
        }
      />
      <DetailBody
        main={
          <>
            <Section index={1} title="อาการเสีย">
              <p className="whitespace-pre-line text-sm leading-relaxed">
                {m.symptom}
              </p>
              <p className="mt-3 text-xs text-muted">
                {m.repairType} ·{" "}
                {m.blocksUsage ? "ใช้งานไม่ได้ระหว่างซ่อม" : "ยังใช้งานได้ระหว่างซ่อม"}
              </p>
            </Section>

            <Section index={2} title="การดำเนินการซ่อม">
              <WorkForm
                id={m.id}
                editable={canWork && !closed}
                technicians={technicians}
                jobs={openJobs.map((j) => ({
                  value: j.id,
                  label: `${j.docNo} · ${j.name}`,
                }))}
                job={
                  m.job
                    ? { id: m.job.id, label: `${m.job.docNo} · ${m.job.name}` }
                    : null
                }
                values={{
                  technicianId: m.technicianId ?? "",
                  repairDetail: m.repairDetail ?? "",
                  partsUsed: m.partsUsed ?? "",
                  vendorName: m.vendorName ?? "",
                  note: m.note ?? "",
                  jobId: m.jobId ?? "",
                }}
              />
            </Section>

            <Section
              index={3}
              title="ค่าใช้จ่าย"
              aside={
                <span className="flex items-center gap-2">
                  <span className="text-base font-semibold tabular-nums">
                    {fmtMoney(m.totalCost)} บาท
                  </span>
                  <InfoTip>
                    ค่าใช้จ่ายรวม = ค่าแรง + ค่าอะไหล่ + ค่าใช้จ่ายอื่น
                    นับเข้ารายงานประจำเดือนตามวันที่ปิดงาน เมื่อสถานะเป็นซ่อมเสร็จหรือซ่อมไม่ได้
                    · อะไหล่ที่เบิกจากคลังตัดสต็อกทันที และไม่นับซ้ำในค่าใช้จ่ายประจำเดือน
                    (นับไปแล้วตอนซื้อเข้าคลัง) · ถ้างานซ่อมผูกกับงาน ค่าซ่อมทั้งหมดรวมในสรุปงาน
                  </InfoTip>
                </span>
              }
            >
              <CostEditor
                id={m.id}
                editable={canEditCosts}
                closed={closed}
                canUseStock={canUseStock}
                materials={stockMaterials.map((x) => ({
                  id: x.id,
                  label: `${x.code} ${x.name}`,
                  unit: x.unit.name,
                  onHand: x.quantityOnHand.toString(),
                  price: x.unitPrice.toString(),
                }))}
                lines={m.costs.map((c) => ({
                  id: c.id,
                  type: c.type,
                  description: c.description,
                  quantity: c.quantity.toString(),
                  unitCost: c.unitCost.toString(),
                  amount: c.amount.toString(),
                  material:
                    c.material && c.stockTxId
                      ? { id: c.material.id, code: c.material.code }
                      : null,
                }))}
              />
            </Section>

            <Section
              index={4}
              title="รูปภาพก่อนและหลังซ่อม"
              collapsible
              defaultOpen={m.attachments.length > 0}
              count={m.attachments.length}
            >
              <AttachmentPanel
                module="maintenance"
                refId={m.id}
                canEdit={canWork || m.reporterId === actor.id}
                kinds={[
                  { value: "before", label: "รูปภาพก่อนซ่อม", imagesOnly: true },
                  ...(canWork
                    ? [
                        {
                          value: "after",
                          label: "รูปภาพหลังซ่อม",
                          imagesOnly: true,
                        },
                      ]
                    : []),
                  { value: "document", label: "เอกสาร (ใบเสนอราคา/ใบเสร็จ)" },
                ]}
                items={m.attachments.map((a) => ({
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
            {m.equipment ? (
              <SideCard title="อุปกรณ์">
                <MetaList
                  items={[
                    {
                      label: "รหัส",
                      value: (
                        <Link
                          href={`/equipment/${m.equipment.id}`}
                          className="font-mono text-brand hover:underline"
                        >
                          {m.equipment.code}
                        </Link>
                      ),
                    },
                    {
                      label: "สถานะขณะนี้",
                      value: (
                        <StatusBadge
                          map={EQUIPMENT_STATUS}
                          value={m.equipment.status}
                        />
                      ),
                    },
                    {
                      label: "สถานะหลังปิดงาน",
                      value: m.equipmentStatusAfter ? (
                        <StatusBadge
                          map={EQUIPMENT_STATUS}
                          value={m.equipmentStatusAfter}
                        />
                      ) : (
                        "-"
                      ),
                    },
                  ]}
                />
              </SideCard>
            ) : m.vehicle ? (
              <SideCard title="รถ">
                <MetaList
                  items={[
                    {
                      label: "ทะเบียน",
                      value: (
                        <Link
                          href={`/vehicles/${m.vehicle.id}`}
                          className="font-mono text-brand hover:underline"
                        >
                          {m.vehicle.plateNo}
                        </Link>
                      ),
                    },
                    { label: "รถ", value: target.name },
                  ]}
                />
              </SideCard>
            ) : null}
            <SideCard title="งาน">
              {m.job ? (
                <Link
                  href={`/jobs/${m.job.id}`}
                  className="text-sm text-brand hover:underline"
                >
                  <span className="font-mono">{m.job.docNo}</span> ·{" "}
                  {m.job.name}
                </Link>
              ) : (
                <p className="text-sm text-muted">ไม่ได้ผูกกับงาน</p>
              )}
              <p className="mt-1 text-xs text-muted">
                ค่าซ่อมของใบนี้นับรวมในสรุปงานที่เลือก
              </p>
            </SideCard>
            <SideCard title="ค่าใช้จ่ายแยกประเภท">
              <MetaList
                items={[
                  { label: "ค่าแรง", value: fmtMoney(m.laborCost) },
                  { label: "ค่าอะไหล่", value: fmtMoney(m.partsCost) },
                  { label: "ค่าใช้จ่ายอื่น", value: fmtMoney(m.otherCost) },
                  {
                    label: "รวม",
                    value: (
                      <span className="font-semibold">
                        {fmtMoney(m.totalCost)}
                      </span>
                    ),
                  },
                ]}
              />
            </SideCard>
            <SideCard title="ข้อมูลงานซ่อม">
              <MetaList
                items={[
                  { label: "ผู้แจ้ง", value: n(m.reporterId) },
                  { label: "วันที่แจ้ง", value: fmtDateTime(m.reportedAt) },
                  {
                    label: "ผู้รับผิดชอบ",
                    value: m.technicianId ? n(m.technicianId) : "ยังไม่ระบุ",
                  },
                  { label: "เริ่มซ่อม", value: fmtDateTime(m.startedAt) },
                  { label: "ปิดงาน", value: fmtDateTime(m.completedAt) },
                ]}
              />
            </SideCard>
            <SideCard title="ประวัติสถานะ">
              <StatusTimeline
                items={m.history}
                map={MAINTENANCE_STATUS}
                name={n}
              />
            </SideCard>
          </>
        }
      />
    </>
  );
}
