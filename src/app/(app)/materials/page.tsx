import type { Metadata } from "next";
import { packBreakdown } from "@/lib/pack";
import { BulkMenu } from "@/components/ui/bulk-menu";
import { exportHref } from "@/lib/export-href";
import { compactUi } from "@/lib/ui-mode";
import Link from "next/link";
import { Badge, StatusBadge } from "@/components/ui/badge";
import { ButtonLink } from "@/components/ui/button";
import type { Column } from "@/components/ui/data-table";
import { DataTable } from "@/components/ui/data-table";
import { EmptyState } from "@/components/ui/empty-state";
import {
  FilterBar,
  FilterInput,
  FilterSelect,
} from "@/components/ui/filter-bar";
import { Icon } from "@/components/ui/icon";
import { PageHeader } from "@/components/ui/page-header";
import { Kpi } from "@/components/ui/command";
import { Thumb } from "@/components/ui/thumb";
import { Pagination } from "@/components/ui/pagination";
import { requireActor } from "@/lib/auth/current";
import { can } from "@/lib/authz";
import { prisma } from "@/lib/db";
import { fmtMoney, fmtNumber } from "@/lib/format";
import { param, toQuery, type SearchParams } from "@/lib/search-params";
import { STOCK_STATUS } from "@/lib/status-labels";
import { listMaterials, materialWhere } from "@/services/material";

export const metadata: Metadata = { title: "วัสดุสิ้นเปลือง" };

type Row = Awaited<ReturnType<typeof listMaterials>>["items"][number];

export default async function MaterialsPage({
  searchParams,
}: {
  searchParams: Promise<SearchParams>;
}) {
  const actor = await requireActor("material:read");
  const compact = compactUi();
  const sp = await searchParams;
  const query = toQuery(sp);
  const categoryId = param(sp, "categoryId");
  // Compact layout: category chips above the table; on "ทั้งหมด" the rows come sorted by category with a heading per category.
  const byCategory = compact && !categoryId;
  const anyCategory = new URLSearchParams(query);
  anyCategory.delete("categoryId");
  const [result, categories, locations, baseWhere, lowPerCategory] = await Promise.all([
    listMaterials(query, { byCategory }),
    prisma.materialCategory.findMany({
      where: { isActive: true },
      orderBy: { name: "asc" },
    }),
    prisma.location.findMany({
      where: { isActive: true },
      orderBy: { code: "asc" },
    }),
    compact ? materialWhere(anyCategory) : Promise.resolve(null),
    compact
      ? prisma.$queryRaw<{ id: string }[]>`
          SELECT id FROM materials
          WHERE status = 'ACTIVE' AND reuse_of_id IS NULL AND quantity_on_hand <= min_quantity`
      : Promise.resolve([]),
  ]);
  // Per-category counts under the current filters (all of them but the category itself); low = needs restocking.
  const [perCategory, lowGroups] = baseWhere
    ? await Promise.all([
        prisma.material.groupBy({ by: ["categoryId"], _count: true, where: baseWhere }),
        prisma.material.groupBy({
          by: ["categoryId"],
          _count: true,
          where: { AND: [baseWhere, { id: { in: lowPerCategory.map((r) => r.id) } }] },
        }),
      ])
    : [[], []];
  const categoryCount = new Map(perCategory.map((g) => [g.categoryId, g._count]));
  const lowCount = new Map(lowGroups.map((g) => [g.categoryId, g._count]));
  const [figures] = await prisma.$queryRaw<
    { total: bigint; low: bigint; out_: bigint; value: string | null }[]
  >`
    SELECT count(*) total, count(*) FILTER (WHERE quantity_on_hand <= min_quantity AND quantity_on_hand > 0 AND reuse_of_id IS NULL) low, count(*) FILTER (WHERE quantity_on_hand <= 0 AND reuse_of_id IS NULL) out_, sum(quantity_on_hand * unit_price)::text value
    FROM materials WHERE status = 'ACTIVE'`;
  const locationName = new Map(locations.map((l) => [l.id, l.name]));
  const filtered = ["q", "categoryId", "locationId", "stockStatus"].some((k) =>
    param(sp, k),
  );

  const columns: Column<Row>[] = [
    {
      header: "รหัสวัสดุ",
      className: "whitespace-nowrap",
      cell: (m) => (
        <Link
          href={`/materials/${m.id}`}
          className="font-mono text-brand hover:underline"
        >
          {m.code}
        </Link>
      ),
    },
    {
      header: "ชื่อวัสดุ",
      className: "min-w-[13rem]",
      cell: (m) => (
        <span className="flex items-center gap-3">
          <Thumb
            attachmentId={m.photoId}
            alt={m.name}
            size={40}
            icon="materials"
          />
          <span className="font-medium">{m.name}</span>
        </span>
      ),
    },
    {
      header: "ประเภท",
      className: "whitespace-nowrap",
      cell: (m) => m.category.name,
      hideBelow: "xl",
    },
    {
      header: "หน่วย",
      className: "whitespace-nowrap",
      cell: (m) => m.unit.name,
      hideBelow: "lg",
    },
    {
      header: "คงเหลือ",
      align: "right",
      cell: (m) => (
        <span
          className={
            m.stockStatus === "NORMAL" || m.reuseOfId
              ? ""
              : "font-semibold text-danger"
          }
        >
          {fmtNumber(m.quantityOnHand)}
          {packBreakdown(Number(m.quantityOnHand), m.unit.name, m.packUnits.map((u) => ({ name: u.name, factor: Number(u.factor) }))) && (
            <span className="block text-[11px] font-normal text-muted">
              {packBreakdown(Number(m.quantityOnHand), m.unit.name, m.packUnits.map((u) => ({ name: u.name, factor: Number(u.factor) })))}
            </span>
          )}
        </span>
      ),
    },
    {
      header: "ขั้นต่ำ",
      align: "right",
      cell: (m) => fmtNumber(m.minQuantity),
      hideBelow: "sm",
    },
    {
      header: "จุดจัดเก็บ",
      className: "whitespace-nowrap",
      cell: (m) =>
        m.locationId ? (locationName.get(m.locationId) ?? "-") : "-",
      hideBelow: "xl",
    },
    {
      header: "ราคา/หน่วย",
      align: "right",
      cell: (m) => fmtMoney(m.unitPrice),
      hideBelow: "xl",
    },
    {
      header: "มูลค่าคงเหลือ",
      align: "right",
      cell: (m) => fmtMoney(m.stockValue),
      hideBelow: "md",
    },
    {
      header: "สถานะสต็อก",
      cell: (m) => (
        <span className="inline-flex items-center gap-1">
          {m.reuseOfId ? (
            <Badge tone="info">ของใช้ซ้ำ</Badge>
          ) : (
            <>
              {m.stockStatus !== "NORMAL" && (
                <Icon
                  name="alert"
                  size={14}
                  className="text-danger"
                  aria-label="ต้องเติมสต็อก"
                />
              )}
              <StatusBadge map={STOCK_STATUS} value={m.stockStatus} />
            </>
          )}
        </span>
      ),
    },
    ...(compact
      ? []
      : ([
          {
            header: "จัดการ",
            align: "right",
            className: "whitespace-nowrap",
            cell: (m) => (
              <Link
                href={`/materials/${m.id}`}
                className="text-sm text-brand hover:underline"
              >
                ดูรายละเอียด
              </Link>
            ),
          },
        ] as Column<Row>[])),
  ];

  return (
    <>
      <PageHeader
        title="วัสดุสิ้นเปลือง"
        description="วัสดุคงเหลือ จุดจัดเก็บ และสถานะสต็อก"
        help="ยอดคงเหลือเปลี่ยนได้ผ่านการรับ จ่าย คืน หรือปรับยอดเท่านั้น ทุกการเปลี่ยนแปลงบันทึกในประวัติการเคลื่อนไหว"
        actions={
          <>
            {Number(figures.low) + Number(figures.out_) > 0 &&
              can(actor, "po:read") && (
                <ButtonLink href="/purchase-orders/reorder" variant="secondary">
                  สั่งซื้อของใกล้หมด
                </ButtonLink>
              )}
            {can(actor, "material:write") && (
              <>
                <BulkMenu
                  items={[
                    { href: "/materials/bulk-edit", label: "แก้ไขหลายรายการ", hint: "ขั้นต่ำ ราคา ร้าน ที่เก็บ" },
                    { href: "/materials/import", label: "นำเข้าจาก Excel" },
                    { href: exportHref("materials", query), label: "ส่งออก Excel", hint: "รายการตามตัวกรองที่ใช้อยู่", download: true },
                  ]}
                />
              </>
            )}
            {can(actor, "material:write") && (
              <ButtonLink href="/materials/new">
                <Icon name="plus" size={16} /> เพิ่มวัสดุ
              </ButtonLink>
            )}
          </>
        }
      />
      <div className="mb-4 grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-4">
        <Kpi
          href="/materials"
          label="วัสดุที่ใช้งาน"
          value={fmtNumber(Number(figures.total))}
          unit="รายการ"
          icon="materials"
          hint="ไม่นับที่ปิดใช้งาน"
        />
        <Kpi
          href="/materials?stockStatus=LOW"
          label="ใกล้หมด"
          value={fmtNumber(Number(figures.low))}
          unit="รายการ"
          icon="alert"
          tone="warning"
          accent={Number(figures.low) ? "warning" : "none"}
          colorValue
          hint="ถึงหรือต่ำกว่าจำนวนขั้นต่ำ"
        />
        <Kpi
          href="/materials?stockStatus=OUT_OF_STOCK"
          label="หมดสต็อก"
          value={fmtNumber(Number(figures.out_))}
          unit="รายการ"
          icon="alert"
          tone="danger"
          accent={Number(figures.out_) ? "danger" : "none"}
          colorValue
          hint="ควรสั่งซื้อเพิ่ม"
        />
        <Kpi
          label="มูลค่าคงเหลือรวม"
          value={fmtMoney(figures.value ?? 0)}
          unit="บาท"
          icon="expense"
          tone="success"
          hint="คงเหลือ × ราคาต่อหน่วย"
        />
      </div>
      <FilterBar
        basePath="/materials"
        tagCounts={
          compact
            ? { categoryId: Object.fromEntries(categories.map((c) => [c.id, { count: categoryCount.get(c.id) ?? 0, alert: lowCount.get(c.id) ?? 0 }])) }
            : undefined
        }
      >
        <FilterInput
          label="รหัสหรือชื่อวัสดุ"
          name="q"
          defaultValue={param(sp, "q")}
          placeholder="เช่น MAT-2026-0001"
        />
        <FilterSelect
          label="ประเภทวัสดุ"
          name="categoryId"
          defaultValue={categoryId}
          options={categories.map((c) => ({ value: c.id, label: c.name }))}
        />
        <FilterSelect
          label="จุดจัดเก็บ"
          name="locationId"
          defaultValue={param(sp, "locationId")}
          options={locations.map((l) => ({
            value: l.id,
            label: `${l.code} · ${l.name}`,
          }))}
        />
        <FilterSelect
          label="สถานะสต็อก"
          name="stockStatus"
          defaultValue={param(sp, "stockStatus")}
          options={[
            { value: "LOW", label: "ต้องเติม (ถึง/ต่ำกว่าขั้นต่ำ/หมด)" },
            { value: "NORMAL", label: STOCK_STATUS.NORMAL.label },
            { value: "AT_MIN", label: STOCK_STATUS.AT_MIN.label },
            { value: "BELOW_MIN", label: STOCK_STATUS.BELOW_MIN.label },
            { value: "OUT_OF_STOCK", label: STOCK_STATUS.OUT_OF_STOCK.label },
          ]}
        />
      </FilterBar>
      <DataTable
        columns={columns}
        rows={result.items}
        rowKey={(m) => m.id}
        group={
          byCategory
            ? (m) => ({
                key: m.categoryId,
                label: (
                  <>
                    {m.category.name}{" "}
                    <span className="font-normal text-muted">· {fmtNumber(categoryCount.get(m.categoryId) ?? 0)} รายการ</span>
                    {!!lowCount.get(m.categoryId) && (
                      <span className="ml-1.5 font-normal text-danger">· ใกล้หมด/หมด {fmtNumber(lowCount.get(m.categoryId)!)}</span>
                    )}
                  </>
                ),
              })
            : undefined
        }
        rowHref={(m) => `/materials/${m.id}`}
        rowClassName={(m) =>
          m.stockStatus === "NORMAL" ? undefined : "bg-danger/5"
        }
        empty={
          <EmptyState
            title={filtered ? "ไม่พบวัสดุที่ตรงกับตัวกรอง" : "ยังไม่มีข้อมูลวัสดุ"}
            description={
              filtered ? "ลองเปลี่ยนหรือล้างตัวกรอง" : "เริ่มต้นด้วยการเพิ่มรายการวัสดุ"
            }
            action={
              !filtered && can(actor, "material:write") ? (
                <ButtonLink href="/materials/new">เพิ่มวัสดุ</ButtonLink>
              ) : undefined
            }
          />
        }
      />
      <Pagination
        basePath="/materials"
        params={Object.fromEntries(query)}
        page={result.page}
        totalPages={result.totalPages}
        total={result.total}
        pageSize={result.pageSize}
      />
    </>
  );
}
