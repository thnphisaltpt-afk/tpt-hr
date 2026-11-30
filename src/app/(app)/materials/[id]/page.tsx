import type { Metadata } from "next";
import { ObjectFacts } from "@/components/object-facts";
import { equipmentInsight, materialInsight } from "@/services/object-insight";
import { packBreakdown } from "@/lib/pack";
import { packsOf } from "@/services/pack-units";
import { PackUnits } from "./pack-units";
import Link from "next/link";
import { notFound } from "next/navigation";
import { Badge, StatusBadge } from "@/components/ui/badge";
import type { Column } from "@/components/ui/data-table";
import { DataTable } from "@/components/ui/data-table";
import { EmptyState } from "@/components/ui/empty-state";
import { FilterBar, MonthYearFilter } from "@/components/ui/filter-bar";
import {
  DetailBody,
  DetailHeader,
  MetaList,
  Notice,
  Section,
  SideCard,
} from "@/components/ui/page-header";
import { Pagination } from "@/components/ui/pagination";
import { dateRange, paging } from "@/lib/api";
import { ButtonLink } from "@/components/ui/button";
import { requireActor } from "@/lib/auth/current";
import { can } from "@/lib/authz";
import { prisma } from "@/lib/db";
import { fmtDateTime, fmtMoney, fmtMonth, fmtNumber } from "@/lib/format";
import {
  param,
  toQuery,
  yearOptions,
  type SearchParams,
} from "@/lib/search-params";
import { STOCK_STATUS, STOCK_TX_TYPE } from "@/lib/status-labels";
import { materialPhotos } from "@/services/material";
import { stockStatus } from "@/services/stock";
import { MaterialGallery } from "./material-gallery";

export const metadata: Metadata = { title: "รายละเอียดวัสดุ" };

export default async function MaterialDetailPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<SearchParams>;
}) {
  const actor = await requireActor("material:read");
  const { id } = await params;
  const sp = await searchParams;
  const material = await prisma.material.findUnique({
    where: { id },
    include: { category: true, unit: true, reuseOf: true, reusable: true },
  });
  if (!material) notFound();

  const query = toQuery(sp);
  const range = dateRange(query); // ?month=&year= → real date-range filter on occurred_at (SRS 18.3)
  const p = paging(query);
  const where = { materialId: id, ...(range ? { occurredAt: range } : {}) };
  const [txs, total, location, supplier, photos] = await Promise.all([
    prisma.stockTransaction.findMany({
      where,
      orderBy: [{ occurredAt: "desc" }, { txNo: "desc" }],
      skip: p.skip,
      take: p.take,
    }),
    prisma.stockTransaction.count({ where }),
    material.locationId
      ? prisma.location.findUnique({ where: { id: material.locationId } })
      : null,
    material.mainSupplierId
      ? prisma.supplier.findUnique({ where: { id: material.mainSupplierId } })
      : null,
    materialPhotos(id),
  ]);
  const packs = (await packsOf([id])).get(id) ?? [];
  const ins = (await materialInsight(id))!;
  const users = new Map(
    (
      await prisma.user.findMany({
        where: { id: { in: [...new Set(txs.map((t) => t.performedById))] } },
        select: { id: true, fullName: true },
      })
    ).map((u) => [u.id, u.fullName]),
  );

  const status = stockStatus(material.quantityOnHand, material.minQuantity);
  const month = Number(param(sp, "month")) || undefined;
  const year = Number(param(sp, "year")) || undefined;
  type Tx = (typeof txs)[number];
  const columns: Column<Tx>[] = [
    {
      header: "วันที่และเวลา",
      cell: (t) => (
        <span className="whitespace-nowrap">{fmtDateTime(t.occurredAt)}</span>
      ),
    },
    {
      header: "เลขที่ธุรกรรม",
      className: "whitespace-nowrap",
      cell: (t) => <span className="font-mono text-xs">{t.txNo}</span>,
      hideBelow: "xl",
    },
    {
      header: "ประเภท",
      cell: (t) => <StatusBadge map={STOCK_TX_TYPE} value={t.type} />,
    },
    {
      header: "ก่อน",
      align: "right",
      cell: (t) => fmtNumber(t.qtyBefore),
      hideBelow: "sm",
    },
    {
      header: "เปลี่ยนแปลง",
      align: "right",
      cell: (t) => (
        <span
          className={t.qtyChange.isNegative() ? "text-danger" : "text-success"}
        >
          {t.qtyChange.isNegative() ? "" : "+"}
          {fmtNumber(t.qtyChange)}
        </span>
      ),
    },
    {
      header: "หลัง",
      align: "right",
      cell: (t) => <span className="font-medium">{fmtNumber(t.qtyAfter)}</span>,
    },
    {
      header: "เอกสารอ้างอิง",
      className: "whitespace-nowrap",
      cell: (t) => <span className="font-mono text-xs">{t.refDocNo}</span>,
    },
    {
      header: "ผู้ดำเนินการ",
      className: "whitespace-nowrap",
      cell: (t) => users.get(t.performedById) ?? "-",
      hideBelow: "lg",
    },
    {
      header: "หมายเหตุ",
      cell: (t) => <span className="text-muted">{t.note ?? "-"}</span>,
      hideBelow: "xl",
    },
  ];

  return (
    <>
      <DetailHeader
        title={material.name}
        subtitle={`${material.code} · ${material.category.name}`}
        status={
          <>
            {material.reuseOfId ? (
              <Badge tone="info">ของใช้ซ้ำ</Badge>
            ) : (
              <StatusBadge map={STOCK_STATUS} value={status} />
            )}
            {material.status !== "ACTIVE" && <Badge>ปิดใช้งาน</Badge>}
          </>
        }
        alert={
          material.reuseOf ? (
            <Notice tone="info">
              ของที่คืนกลับมาใช้ใหม่ของ{" "}
              <Link
                href={`/materials/${material.reuseOf.id}`}
                className="font-medium text-brand-ink hover:underline"
              >
                {material.reuseOf.code} {material.reuseOf.name}
              </Link>{" "}
              · แยกจากของใหม่ จึงไม่กระทบยอดวัสดุสิ้นเปลืองและไม่แจ้งเตือนของหมด ·
              เบิกได้จากใบเบิกตามปกติ
            </Notice>
          ) : material.reusable &&
            Number(material.reusable.quantityOnHand) > 0 ? (
            <Notice tone="info">
              มีของใช้ซ้ำแยกไว้{" "}
              <Link
                href={`/materials/${material.reusable.id}`}
                className="font-medium text-brand-ink hover:underline"
              >
                {fmtNumber(material.reusable.quantityOnHand)}{" "}
                {material.unit.name} ({material.reusable.code})
              </Link>{" "}
              — เบิกของใช้ซ้ำก่อนได้ เพื่อไม่ต้องตัดของใหม่
            </Notice>
          ) : status !== "NORMAL" ? (
            <Notice tone="danger">
              จำนวนคงเหลือ
              {status === "OUT_OF_STOCK"
                ? "หมดแล้ว"
                : "ถึงหรือต่ำกว่าจำนวนขั้นต่ำ"}{" "}
              ควรสั่งซื้อเพิ่ม
            </Notice>
          ) : undefined
        }
        actions={
          <>
            <ButtonLink
              href={`/print/materials/${id}${month && year ? `?year=${year}&month=${month}` : ""}`}
              size="sm"
              variant="secondary"
            >
              พิมพ์บัตรคุมวัสดุ
            </ButtonLink>
            {can(actor, "material:write") && (
              <ButtonLink href={`/materials/${id}/edit`} size="sm">
                แก้ไขข้อมูล
              </ButtonLink>
            )}
          </>
        }
      />
      {(() => {
        const u = material.unit.name;
        const n = (v: number) => v.toLocaleString("th-TH", { maximumFractionDigits: 2 });
        return (
          <ObjectFacts
            advice={ins.advice}
            facts={[
              { label: "คงเหลือ", value: `${n(Number(material.quantityOnHand))} ${u}`, tone: Number(material.quantityOnHand) <= Number(material.minQuantity) ? "danger" : undefined },
              { label: "ขั้นต่ำ", value: `${n(Number(material.minQuantity))} ${u}` },
              { label: "ใช้เฉลี่ย/เดือน", value: `${n(ins.perMonth)} ${u}`, note: "3 เดือนล่าสุด" },
              { label: "พอใช้อีก", value: ins.daysLeft == null ? "-" : `${ins.daysLeft} วัน`, tone: ins.daysLeft != null && ins.daysLeft <= 30 ? "warning" : undefined },
              { label: "ราคารับล่าสุด", value: ins.lastCost == null ? "-" : `${n(ins.lastCost)} บาท`, note: ins.lastDoc ?? undefined },
              { label: "รับเข้าล่าสุด", value: ins.lastReceivedAt ? fmtDateTime(ins.lastReceivedAt).split(" ").slice(0, 3).join(" ") : "-" },
            ]}
          />
        );
      })()}
      <DetailBody
        main={
          <Section
            index={1}
            title={`ประวัติการเคลื่อนไหว · ${month && year ? fmtMonth(year, month) : "ทุกเดือน"}`}
            count={total}
            flush
          >
            <div className="border-b border-line px-5 py-3">
              <FilterBar basePath={`/materials/${id}`}>
                <MonthYearFilter
                  month={month}
                  year={year}
                  years={yearOptions()}
                />
              </FilterBar>
            </div>
            <DataTable
              flush
              columns={columns}
              rows={txs}
              rowKey={(t) => t.id}
              empty={
                <EmptyState
                  title="ไม่พบรายการเคลื่อนไหว"
                  description={
                    range
                      ? "ไม่มีธุรกรรมในช่วงเวลาที่เลือก"
                      : "วัสดุนี้ยังไม่มีการรับ จ่าย คืน หรือปรับยอด"
                  }
                />
              }
            />
            <div className="px-5 pb-3">
              <Pagination
                basePath={`/materials/${id}`}
                params={Object.fromEntries(query)}
                page={p.page}
                totalPages={Math.max(1, Math.ceil(total / p.pageSize))}
                total={total}
                pageSize={p.pageSize}
              />
            </div>
          </Section>
        }
        aside={
          <>
            <SideCard
              title={photos.length > 1 ? `รูปวัสดุ (${photos.length})` : "รูปวัสดุ"}
            >
              <MaterialGallery
                photos={photos}
                name={material.name}
                editHref={
                  can(actor, "material:write")
                    ? `/materials/${id}/edit#photos`
                    : undefined
                }
              />
            </SideCard>
            <SideCard title="สต็อกปัจจุบัน">
              <p
                className={`text-2xl font-semibold tabular-nums ${status === "NORMAL" ? "text-fg" : "text-danger"}`}
              >
                {fmtNumber(material.quantityOnHand)}{" "}
                <span className="text-sm font-normal text-muted">
                  {material.unit.name}
                </span>
              </p>
              {packBreakdown(Number(material.quantityOnHand), material.unit.name, packs) && (
                <p className="text-sm text-muted">{packBreakdown(Number(material.quantityOnHand), material.unit.name, packs)}</p>
              )}
              <div className="mt-3">
                <MetaList
                  items={[
                    {
                      label: "จำนวนขั้นต่ำ",
                      value: `${fmtNumber(material.minQuantity)} ${material.unit.name}`,
                    },
                    {
                      label: "ราคา/หน่วยโดยประมาณ",
                      value: `${fmtMoney(material.unitPrice)} บาท`,
                    },
                    {
                      label: "มูลค่าคงเหลือ",
                      value: `${fmtMoney(material.quantityOnHand.times(material.unitPrice))} บาท`,
                    },
                  ]}
                />
              </div>
            </SideCard>
            <SideCard title="หน่วยบรรจุ">
              <PackUnits id={id} base={material.unit.name} packs={packs} editable={can(actor, "material:write")} />
            </SideCard>
            <SideCard title="ข้อมูลวัสดุ">
              <MetaList
                items={[
                  { label: "หน่วยนับ", value: material.unit.name },
                  {
                    label: "จุดจัดเก็บ",
                    value: location
                      ? `${location.code} · ${location.name}`
                      : "-",
                  },
                  { label: "ผู้จำหน่ายหลัก", value: supplier?.name ?? "-" },
                  ...(material.description
                    ? [{ label: "รายละเอียด", value: material.description }]
                    : []),
                ]}
              />
            </SideCard>
          </>
        }
      />
    </>
  );
}
