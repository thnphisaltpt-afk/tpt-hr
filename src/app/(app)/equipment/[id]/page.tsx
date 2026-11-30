import type { Metadata } from "next";
import { ObjectFacts } from "@/components/object-facts";
import { equipmentInsight, materialInsight } from "@/services/object-insight";
import {
  equipmentExpiryDate,
  equipmentHasExpired,
} from "@/lib/equipment-expiry";
import Link from "next/link";
import { notFound } from "next/navigation";
import { Badge, StatusBadge } from "@/components/ui/badge";
import { DataTable } from "@/components/ui/data-table";
import { EmptyState } from "@/components/ui/empty-state";
import {
  DefinitionGrid,
  DetailBody,
  DetailHeader,
  MetaList,
  Notice,
  Section,
  SideCard,
} from "@/components/ui/page-header";
import { AttachmentPanel } from "@/components/ui/attachment-uploader";
import { requireActor } from "@/lib/auth/current";
import { can } from "@/lib/authz";
import { prisma } from "@/lib/db";
import { masterOptions } from "@/lib/options";
import { fmtDateTime, fmtDay, fmtMoney } from "@/lib/format";
import {
  EQUIPMENT_STATUS,
  LOAN_STATUS,
  MAINTENANCE_STATUS,
} from "@/lib/status-labels";
import { getEquipmentDetail, OPEN_MAINTENANCE } from "@/services/equipment";
import { EquipmentActions } from "./equipment-actions";
import { pmStatus } from "@/lib/equipment-pm";

export const metadata: Metadata = { title: "รายละเอียดอุปกรณ์" };

/** Field labels for the change-history section (SRS 4.5 ส่วนที่ 8). */
const FIELD_LABEL: Record<string, string> = {
  code: "รหัสอุปกรณ์",
  name: "ชื่ออุปกรณ์",
  categoryId: "ประเภท",
  brand: "ยี่ห้อ",
  model: "รุ่น",
  serialNumber: "Serial Number",
  specification: "รายละเอียด",
  registeredAt: "วันที่ขึ้นทะเบียน",
  purchasedAt: "วันที่ซื้อ",
  purchasePrice: "ราคาซื้อ",
  supplierId: "ผู้จำหน่าย",
  locationId: "สถานที่จัดเก็บ",
  departmentId: "แผนก",
  custodianId: "ผู้รับผิดชอบ",
  warrantyUntil: "รับประกันถึง",
  note: "หมายเหตุ",
  status: "สถานะ",
};

export default async function EquipmentDetailPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const actor = await requireActor("equipment:read");
  const { id } = await params;
  const eq = await getEquipmentDetail(id);
  if (!eq) notFound();

  const userIds = [
    ...new Set([
      ...eq.statusHistory.map((h) => h.actorId),
      ...eq.maintenanceOrders.map((m) => m.reporterId),
      ...eq.loanItems.map((l) => l.loan.borrowerId),
    ]),
  ];
  const names = new Map(
    (
      await prisma.user.findMany({
        where: { id: { in: userIds.filter((x): x is string => !!x) } },
        select: { id: true, fullName: true },
      })
    ).map((u) => [u.id, u.fullName]),
  );
  const opts = await masterOptions();
  const idLabels: Record<string, Map<string, string>> = {
    categoryId: new Map(
      opts.equipmentCategories.map((o) => [o.value, o.label]),
    ),
    locationId: new Map(opts.locations.map((o) => [o.value, o.label])),
    departmentId: new Map(opts.departments.map((o) => [o.value, o.label])),
    supplierId: new Map(opts.suppliers.map((o) => [o.value, o.label])),
    custodianId: new Map(opts.users.map((o) => [o.value, o.label])),
  };
  const show = (field: string, v: unknown) => {
    if (v == null || v === "") return "-";
    if (idLabels[field]) return idLabels[field].get(String(v)) ?? String(v);
    if (typeof v === "string" && /^\d{4}-\d{2}-\d{2}T00:00:00/.test(v))
      return fmtDay(v);
    return String(v);
  };
  const openRepairs = eq.maintenanceOrders.filter((m) =>
    (OPEN_MAINTENANCE as readonly string[]).includes(m.status),
  );
  const openPm = openRepairs.find((m) => m.isPreventive);
  const pm = pmStatus(eq.nextPmAt);
  const lastPmOrder = eq.maintenanceOrders.find(
    (m) => m.isPreventive && m.status === "COMPLETED",
  );
  const warrantyActive = eq.warrantyUntil && eq.warrantyUntil >= new Date();
  const canWrite = can(actor, "equipment:write");
  const ins = (await equipmentInsight(id))!;
  const money0 = (n: number | null) => (n == null ? "-" : n.toLocaleString("th-TH", { maximumFractionDigits: 0 }));
  const facts = [
    { label: "มูลค่าคงเหลือ", value: ins.book == null ? "-" : money0(ins.book), note: ins.book == null ? (ins.cost ? "ประเภทยังไม่ตั้งอายุ" : "ไม่มีราคาซื้อ") : `จากราคาซื้อ ${money0(ins.cost)}` },
    { label: "ค่าซ่อมสะสม", value: money0(ins.repairCost), note: `${ins.repairs} งานที่ปิดแล้ว`, tone: ins.advice.tone === "danger" ? ("danger" as const) : undefined },
    { label: "แจ้งซ่อมใน 12 เดือน", value: `${ins.repairsYear} ครั้ง`, tone: ins.repairsYear >= 3 ? ("warning" as const) : undefined },
    { label: "ถูกยืม", value: `${ins.loans} ครั้ง` },
    { label: "อายุใช้งาน", value: ins.ageDays >= 365 ? `${(ins.ageDays / 365).toFixed(1)} ปี` : `${ins.ageDays} วัน` },
    {
      label: "ประกัน",
      value: ins.warrantyDays == null ? "-" : ins.warrantyDays < 0 ? "หมดแล้ว" : `อีก ${ins.warrantyDays} วัน`,
      tone: ins.warrantyDays != null && ins.warrantyDays >= 0 && ins.warrantyDays <= 30 ? ("warning" as const) : undefined,
    },
  ];

  return (
    <>
      <DetailHeader
        title={eq.name}
        subtitle={`${eq.code} · ${eq.category.name}${eq.location ? ` · ${eq.location.name}` : ""}`}
        status={
          <span className="inline-flex flex-wrap gap-2">
            <StatusBadge map={EQUIPMENT_STATUS} value={eq.status} />
            {eq.status !== "RETIRED" &&
              equipmentHasExpired(eq.registeredAt) && (
                <Badge tone="danger">หมดอายุ</Badge>
              )}
          </span>
        }
        alert={
          openRepairs.length > 0 ? (
            <Notice>
              มีงานซ่อมที่ยังไม่ปิด {openRepairs.length} รายการ:{" "}
              {openRepairs.map((r, i) => (
                <span key={r.id}>
                  {i > 0 && ", "}
                  <Link
                    href={`/maintenance/${r.id}`}
                    className="font-mono underline"
                  >
                    {r.docNo}
                  </Link>
                </span>
              ))}
            </Notice>
          ) : undefined
        }
        actions={
          <EquipmentActions
            id={eq.id}
            code={eq.code}
            status={eq.status}
            openRepairs={openRepairs.length}
            canWrite={canWrite}
            canRetire={can(actor, "equipment:retire")}
            canReport={
              can(actor, "maintenance:create") && eq.status !== "RETIRED"
            }
            canOpenPm={
              can(actor, "maintenance:create") &&
              eq.status !== "RETIRED" &&
              !!eq.nextPmAt &&
              !openPm
            }
          />
        }
      />
      <ObjectFacts facts={facts} advice={ins.advice} />
      <DetailBody
        main={
          <>
            <Section index={1} title="ข้อมูลทั่วไป">
              <DefinitionGrid
                items={[
                  { label: "ยี่ห้อ", value: eq.brand ?? "-" },
                  { label: "รุ่น", value: eq.model ?? "-" },
                  {
                    label: "Serial Number",
                    value: (
                      <span className="font-mono">
                        {eq.serialNumber ?? "-"}
                      </span>
                    ),
                  },
                  { label: "วันที่ขึ้นทะเบียน", value: fmtDay(eq.registeredAt) },
                  {
                    label: "วันหมดอายุ (ครบ 3 เดือน)",
                    value: (
                      <span
                        className={
                          eq.status !== "RETIRED" &&
                          equipmentHasExpired(eq.registeredAt)
                            ? "text-danger font-semibold"
                            : ""
                        }
                      >
                        {fmtDay(equipmentExpiryDate(eq.registeredAt))}
                      </span>
                    ),
                  },
                  {
                    label: "รายละเอียดหรือคุณสมบัติ",
                    value: (
                      <span className="whitespace-pre-line">
                        {eq.specification ?? "-"}
                      </span>
                    ),
                  },
                  { label: "หมายเหตุ", value: eq.note ?? "-" },
                ]}
              />
            </Section>

            <Section
              index={2}
              title="รูปภาพและเอกสาร"
              count={eq.attachments.length}
            >
              <AttachmentPanel
                module="equipment"
                refId={eq.id}
                canEdit={canWrite}
                kinds={[
                  { value: "image", label: "รูปภาพ", imagesOnly: true },
                  { value: "document", label: "เอกสาร" },
                ]}
                items={eq.attachments.map((a) => ({
                  id: a.id,
                  fileName: a.fileName,
                  mimeType: a.mimeType,
                  kind: a.kind,
                }))}
              />
            </Section>

            <Section
              index={3}
              title="ประวัติการซ่อม"
              count={eq.maintenanceOrders.length}
              flush
              collapsible
              defaultOpen={eq.maintenanceOrders.length > 0}
            >
              <DataTable
                flush
                rows={eq.maintenanceOrders}
                rowKey={(m) => m.id}
                rowHref={(m) => `/maintenance/${m.id}`}
                empty={
                  <EmptyState title="ยังไม่มีประวัติการซ่อม" icon="maintenance" />
                }
                columns={[
                  {
                    header: "เลขที่",
                    className: "whitespace-nowrap font-mono text-xs text-brand",
                    cell: (m) => m.docNo,
                  },
                  {
                    header: "วันที่แจ้ง",
                    className: "whitespace-nowrap",
                    cell: (m) => fmtDateTime(m.reportedAt),
                  },
                  {
                    header: "อาการ",
                    className: "min-w-[10rem]",
                    cell: (m) => m.symptom,
                  },
                  {
                    header: "ผู้แจ้ง",
                    className: "whitespace-nowrap",
                    cell: (m) => names.get(m.reporterId) ?? "-",
                    hideBelow: "lg",
                  },
                  {
                    header: "ค่าใช้จ่าย",
                    align: "right",
                    cell: (m) => fmtMoney(m.totalCost),
                  },
                  {
                    header: "สถานะ",
                    cell: (m) => (
                      <StatusBadge map={MAINTENANCE_STATUS} value={m.status} />
                    ),
                  },
                ]}
              />
            </Section>

            <Section
              index={4}
              title="ประวัติการยืมและคืน"
              count={eq.loanItems.length}
              flush
              collapsible
              defaultOpen={eq.loanItems.length > 0}
            >
              <DataTable
                flush
                rows={eq.loanItems}
                rowKey={(l) => l.id}
                rowHref={(l) => `/loans/${l.loanId}`}
                empty={<EmptyState title="ยังไม่มีประวัติการยืม" icon="loan" />}
                columns={[
                  {
                    header: "เลขที่ใบยืม",
                    className: "whitespace-nowrap font-mono text-xs text-brand",
                    cell: (l) => l.loan.docNo,
                  },
                  {
                    header: "ผู้ยืม",
                    cell: (l) => names.get(l.loan.borrowerId) ?? "-",
                  },
                  {
                    header: "วันที่ยืม",
                    cell: (l) => fmtDateTime(l.loan.loanedAt),
                    hideBelow: "md",
                  },
                  {
                    header: "กำหนดคืน",
                    cell: (l) => fmtDateTime(l.loan.dueAt),
                    hideBelow: "lg",
                  },
                  { header: "คืนจริง", cell: (l) => fmtDateTime(l.returnedAt) },
                  {
                    header: "สถานะ",
                    cell: (l) => (
                      <StatusBadge map={LOAN_STATUS} value={l.loan.status} />
                    ),
                  },
                ]}
              />
            </Section>

            <Section
              index={5}
              title="ประวัติการแก้ไขข้อมูล"
              count={eq.audit.length}
              collapsible
              defaultOpen={false}
            >
              {eq.audit.length === 0 ? (
                <p className="text-sm text-muted">ไม่มีรายการ</p>
              ) : (
                <ol className="space-y-3 border-l border-line pl-4">
                  {eq.audit.map((l) => (
                    <li key={l.id} className="text-sm">
                      <span className="text-muted">
                        {fmtDateTime(l.createdAt)}
                      </span>{" "}
                      · {l.actorName ?? "ระบบ"} ·{" "}
                      <span className="font-medium">{l.action}</span>
                      {l.action === "UPDATE" &&
                        l.newValue &&
                        typeof l.newValue === "object" && (
                          <ul className="mt-0.5 text-xs text-muted">
                            {Object.entries(
                              l.newValue as Record<string, unknown>,
                            ).map(([k, v]) => (
                              <li key={k}>
                                {FIELD_LABEL[k] ?? k}:{" "}
                                <s>
                                  {show(
                                    k,
                                    (l.oldValue as Record<string, unknown>)?.[
                                      k
                                    ],
                                  )}
                                </s>{" "}
                                → <span className="text-fg">{show(k, v)}</span>
                              </li>
                            ))}
                          </ul>
                        )}
                      {l.note && <p className="text-xs text-muted">{l.note}</p>}
                    </li>
                  ))}
                </ol>
              )}
            </Section>
          </>
        }
        aside={
          <>
            <SideCard title="สถานที่และผู้รับผิดชอบ">
              <MetaList
                items={[
                  {
                    label: "สถานที่จัดเก็บ",
                    value: eq.location
                      ? `${eq.location.code} · ${eq.location.name}`
                      : "-",
                  },
                  { label: "แผนก", value: eq.department?.name ?? "-" },
                  { label: "ผู้รับผิดชอบ", value: eq.custodian?.fullName ?? "-" },
                ]}
              />
            </SideCard>
            <SideCard title="บำรุงรักษาตามรอบ">
              {eq.pmEveryMonths || eq.nextPmAt ? (
                <MetaList
                  items={[
                    {
                      label: "รอบ",
                      value: eq.pmEveryMonths
                        ? `ทุก ${eq.pmEveryMonths} เดือน`
                        : "ไม่ได้ตั้งรอบ (ครั้งเดียว)",
                    },
                    {
                      label: "ครั้งถัดไป",
                      value: eq.nextPmAt ? (
                        <span className="inline-flex flex-wrap items-center gap-1.5">
                          {fmtDay(eq.nextPmAt)}{" "}
                          {pm && (
                            <Badge
                              tone={
                                pm.state === "overdue"
                                  ? "danger"
                                  : pm.state === "soon"
                                    ? "warning"
                                    : "success"
                              }
                            >
                              {pm.text}
                            </Badge>
                          )}
                        </span>
                      ) : (
                        "-"
                      ),
                    },
                    {
                      label: "ทำครั้งล่าสุด",
                      value: eq.lastPmAt
                        ? `${fmtDay(eq.lastPmAt)}${lastPmOrder ? ` · ${lastPmOrder.docNo}` : ""}`
                        : "-",
                    },
                    ...(openPm
                      ? [
                          {
                            label: "ใบงานที่เปิดอยู่",
                            value: (
                              <Link
                                href={`/maintenance/${openPm.id}`}
                                className="font-mono text-brand hover:underline"
                              >
                                {openPm.docNo}
                              </Link>
                            ),
                          },
                        ]
                      : []),
                    ...(eq.pmChecklist
                      ? [
                          {
                            label: "สิ่งที่ต้องทำ",
                            value: (
                              <span className="whitespace-pre-line">
                                {eq.pmChecklist}
                              </span>
                            ),
                          },
                        ]
                      : []),
                  ]}
                />
              ) : (
                <p className="text-sm text-muted">
                  ยังไม่ได้ตั้งรอบ · ตั้งได้ใน “แก้ไขข้อมูล” หัวข้อ 4
                </p>
              )}
            </SideCard>
            <SideCard title="การจัดซื้อและประกัน">
              <MetaList
                items={[
                  { label: "วันที่ซื้อ", value: fmtDay(eq.purchasedAt) },
                  {
                    label: "ราคาซื้อ",
                    value: eq.purchasePrice
                      ? `${fmtMoney(eq.purchasePrice)} บาท`
                      : "-",
                  },
                  { label: "ผู้จำหน่าย", value: eq.supplier?.name ?? "-" },
                  {
                    label: "รับประกันถึง",
                    value: eq.warrantyUntil ? (
                      <span className="inline-flex flex-wrap items-center gap-1.5">
                        {fmtDay(eq.warrantyUntil)}{" "}
                        {warrantyActive ? (
                          <Badge tone="success">อยู่ในประกัน</Badge>
                        ) : (
                          <Badge>หมดประกัน</Badge>
                        )}
                      </span>
                    ) : (
                      "-"
                    ),
                  },
                ]}
              />
            </SideCard>
            <SideCard title="ประวัติสถานะ">
              <ol id="history" className="space-y-3 border-l border-line pl-4">
                {eq.statusHistory.map((h) => (
                  <li key={h.id} className="text-sm">
                    <div className="flex flex-wrap items-center gap-1.5">
                      {h.fromStatus && (
                        <StatusBadge
                          map={EQUIPMENT_STATUS}
                          value={h.fromStatus}
                        />
                      )}
                      {h.fromStatus && <span className="text-muted">→</span>}
                      <StatusBadge map={EQUIPMENT_STATUS} value={h.toStatus} />
                    </div>
                    <p className="mt-0.5 text-xs text-muted">
                      {fmtDateTime(h.createdAt)} ·{" "}
                      {names.get(h.actorId ?? "") ?? "ระบบ"}
                    </p>
                    {h.note && (
                      <p className="mt-0.5 text-xs text-muted">{h.note}</p>
                    )}
                  </li>
                ))}
              </ol>
            </SideCard>
            <SideCard title="ข้อมูลระบบ">
              <MetaList
                items={[
                  { label: "สร้างเมื่อ", value: fmtDateTime(eq.createdAt) },
                  { label: "แก้ไขล่าสุด", value: fmtDateTime(eq.updatedAt) },
                ]}
              />
            </SideCard>
          </>
        }
      />
    </>
  );
}
