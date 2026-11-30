import type { Metadata } from "next";
import { BulkMenu } from "@/components/ui/bulk-menu";
import { exportHref } from "@/lib/export-href";
import { compactUi } from "@/lib/ui-mode";
import {
  equipmentExpiryDate,
  equipmentHasExpired,
} from "@/lib/equipment-expiry";
import Link from "next/link";
import { Badge, StatusBadge } from "@/components/ui/badge";
import { ButtonLink, buttonClass } from "@/components/ui/button";
import { DataTable, type Column } from "@/components/ui/data-table";
import { EmptyState } from "@/components/ui/empty-state";
import {
  FilterBar,
  FilterInput,
  FilterSelect,
  MonthYearFilter,
} from "@/components/ui/filter-bar";
import { Icon } from "@/components/ui/icon";
import { PageHeader } from "@/components/ui/page-header";
import { Pagination } from "@/components/ui/pagination";
import { Kpi } from "@/components/ui/command";
import { Thumb } from "@/components/ui/thumb";
import { requireActor } from "@/lib/auth/current";
import { can } from "@/lib/authz";
import { prisma } from "@/lib/db";
import { fmtDay, fmtMonth, fmtNumber } from "@/lib/format";
import { masterOptions } from "@/lib/options";
import {
  param,
  toQuery,
  yearOptions,
  type SearchParams,
} from "@/lib/search-params";
import { EQUIPMENT_STATUS } from "@/lib/status-labels";
import { equipmentWhere, listEquipment } from "@/services/equipment";

export const metadata: Metadata = { title: "ทะเบียนอุปกรณ์" };

const KPI_STATUS = { all: { not: "RETIRED" } } as const;

type Row = Awaited<ReturnType<typeof listEquipment>>["items"][number];

export default async function EquipmentListPage({
  searchParams,
}: {
  searchParams: Promise<SearchParams>;
}) {
  const actor = await requireActor("equipment:read");
  const sp = await searchParams;
  const query = toQuery(sp);
  const compact = compactUi();
  const categoryId = param(sp, "categoryId");
  // Compact layout: category chips above the table; on "ทั้งหมด" the rows come sorted by category with a heading per category.
  const byCategory = compact && !categoryId;
  const anyCategory = new URLSearchParams(query);
  anyCategory.delete("categoryId");
  const [result, opts, statusGroups, live, perCategory, allCategories] = await Promise.all([
    listEquipment(query, { byCategory }),
    masterOptions(),
    prisma.equipment.groupBy({
      by: ["status"],
      _count: true,
      where: { status: KPI_STATUS.all },
    }),
    prisma.equipment.findMany({
      where: { status: KPI_STATUS.all },
      select: { id: true, code: true, name: true, registeredAt: true },
    }),
    compact
      ? prisma.equipment.groupBy({ by: ["categoryId"], _count: true, where: equipmentWhere(anyCategory) })
      : Promise.resolve([]),
    compact
      ? prisma.equipmentCategory.findMany({ select: { id: true, name: true }, orderBy: { name: "asc" } })
      : Promise.resolve([]),
  ]);
  const categoryCount = new Map(perCategory.map((g) => [g.categoryId, g._count]));
  const countOf = (...s: string[]) =>
    statusGroups
      .filter((g) => s.includes(g.status))
      .reduce((n, g) => n + g._count, 0);
  const totalLive = statusGroups.reduce((n, g) => n + g._count, 0);
  const expired = live
    .filter((e) => equipmentHasExpired(e.registeredAt))
    .sort((a, b) => a.registeredAt.getTime() - b.registeredAt.getTime());
  const supplier = new Map(opts.suppliers.map((o) => [o.value, o.label]));
  // The side panel shows the row picked with ?selected=, or the first row on the page.
  const pickedId = param(sp, "selected");
  const picked = result.items.length && !compact
    ? await prisma.equipment.findUnique({
        where: {
          id:
            pickedId && result.items.some((e) => e.id === pickedId)
              ? pickedId
              : result.items[0].id,
        },
        include: {
          category: true,
          images: { orderBy: { sortOrder: "asc" }, take: 1 },
        },
      })
    : null;
  const selectHref = (id: string) => {
    const q = new URLSearchParams(query);
    q.set("selected", id);
    return `/equipment?${q}`;
  };
  const loc = new Map(opts.locations.map((o) => [o.value, o.label]));
  const user = new Map(opts.users.map((o) => [o.value, o.label]));
  const month = Number(param(sp, "month")) || undefined;
  const year = Number(param(sp, "year")) || undefined;
  const filtered = [...query.keys()].some(
    (k) => k !== "page" && k !== "year" && k !== "selected",
  );

  const columns: Column<Row>[] = [
    {
      header: "ลำดับ",
      align: "right",
      className: "w-12 text-muted",
      cell: (_, i) => (result.page - 1) * result.pageSize + i + 1,
      hideBelow: "xl",
    },
    {
      header: "รูปภาพ",
      cell: (e) => (
        <Thumb attachmentId={e.images[0]?.attachmentId} alt={e.name} />
      ),
      hideBelow: "sm",
    },
    {
      header: "รหัสอุปกรณ์",
      className: "whitespace-nowrap",
      cell: (e) => (
        <Link
          href={`/equipment/${e.id}`}
          className="font-mono text-brand hover:underline"
        >
          {e.code}
        </Link>
      ),
    },
    {
      header: "ชื่ออุปกรณ์",
      className: "min-w-[10rem]",
      cell: (e) => <span className="font-medium">{e.name}</span>,
    },
    {
      header: "ประเภท",
      className: "whitespace-nowrap",
      cell: (e) => e.category.name,
      hideBelow: "xl",
    },
    {
      header: "วันที่ขึ้นทะเบียน",
      className: "whitespace-nowrap",
      cell: (e) => fmtDay(e.registeredAt),
      hideBelow: "xl",
    },
    {
      header: "วันหมดอายุ",
      className: "whitespace-nowrap",
      cell: (e) => (
        <div className="space-y-1">
          <span className="block">
            {fmtDay(equipmentExpiryDate(e.registeredAt))}
          </span>
          {e.status !== "RETIRED" && (
            <Badge
              tone={equipmentHasExpired(e.registeredAt) ? "danger" : "success"}
            >
              {equipmentHasExpired(e.registeredAt) ? "หมดอายุ" : "ยังไม่หมดอายุ"}
            </Badge>
          )}
        </div>
      ),
    },
    {
      header: "สถานที่จัดเก็บ",
      className: "whitespace-nowrap",
      cell: (e) => (e.locationId ? loc.get(e.locationId) : "-"),
      hideBelow: "lg",
    },
    {
      header: "สถานะ",
      cell: (e) => <StatusBadge map={EQUIPMENT_STATUS} value={e.status} />,
    },
    ...(compact
      ? []
      : ([
          {
            header: "การจัดการ",
            align: "right",
            className: "whitespace-nowrap",
            cell: (e) => (
              <span className="inline-flex gap-1.5">
                <Link
                  href={`/equipment/${e.id}`}
                  className={buttonClass("secondary", "sm", "h-7 px-2 text-xs")}
                  title="ดูรายละเอียด"
                >
                  <Icon name="eye" size={14} /> ดู
                </Link>
                {can(actor, "equipment:write") && (
                  <Link
                    href={`/equipment/${e.id}/edit`}
                    className={buttonClass(
                      "secondary",
                      "sm",
                      "h-7 px-2 text-xs",
                    )}
                    title="แก้ไขข้อมูล"
                  >
                    <Icon name="edit" size={14} /> แก้ไข
                  </Link>
                )}
                {e.status !== "RETIRED" && (
                  <Link
                    href={`/maintenance/new?equipmentId=${e.id}`}
                    className={buttonClass("ghost", "sm", "h-7 px-2 text-xs")}
                    title="แจ้งซ่อมอุปกรณ์นี้"
                    aria-label="แจ้งซ่อมอุปกรณ์นี้"
                  >
                    <Icon name="maintenance" size={14} />
                    <span className="hidden 2xl:inline">แจ้งซ่อม</span>
                  </Link>
                )}
              </span>
            ),
          },
        ] as Column<Row>[])),
  ];

  return (
    <>
      <PageHeader
        title="ทะเบียนอุปกรณ์"
        description={`ทะเบียนอุปกรณ์และเครื่องมือรายชิ้น${month && year ? ` · ขึ้นทะเบียน ${fmtMonth(year, month)}` : ""}`}
        actions={
          can(actor, "equipment:write") && (
            <>
              <BulkMenu
                items={[
                  { href: "/equipment/bulk-edit", label: "แก้ไขหลายรายการ", hint: "สถานที่ แผนก ผู้รับผิดชอบ รอบบำรุงรักษา" },
                  { href: "/equipment/status", label: "เปลี่ยนสถานะหลายชิ้น", hint: "เช่น เลิกใช้งานพร้อมกัน" },
                  { href: "/equipment/import", label: "นำเข้าจาก Excel" },
                  { href: exportHref("equipment", query), label: "ส่งออก Excel", hint: "รายการตามตัวกรองที่ใช้อยู่", download: true },
                ]}
              />
              <ButtonLink href="/equipment/new">
                <Icon name="plus" size={16} /> เพิ่มอุปกรณ์
              </ButtonLink>
            </>
          )
        }
      />
      <div className="mb-4 grid grid-cols-2 gap-3 lg:grid-cols-5">
        <Kpi
          href="/equipment"
          label="ทรัพย์สินทั้งหมด"
          value={fmtNumber(totalLive)}
          unit="รายการ"
          hint="ไม่รวมที่เลิกใช้งาน"
        />
        <Kpi
          href="/equipment?status=AVAILABLE"
          label="พร้อมใช้งาน"
          value={fmtNumber(countOf("AVAILABLE"))}
          unit="ชิ้น"
          accent="success"
          colorValue
          hint={
            totalLive
              ? `${fmtNumber((countOf("AVAILABLE") / totalLive) * 100, 1)}% ของทั้งหมด`
              : "-"
          }
        />
        <Kpi
          href="/equipment?status=UNDER_REPAIR"
          label="กำลังซ่อมบำรุง"
          value={fmtNumber(countOf("UNDER_REPAIR"))}
          unit="ชิ้น"
          accent="warning"
          colorValue
          hint="มีใบแจ้งซ่อมที่ยังไม่ปิด"
        />
        <Kpi
          href="/equipment?status=ON_LOAN"
          label="ถูกยืมอยู่"
          value={fmtNumber(countOf("ON_LOAN"))}
          unit="ชิ้น"
          accent="info"
          colorValue
          hint="ตามใบเบิกที่ยังไม่คืน"
        />
        <Kpi
          className="col-span-2 lg:col-span-1"
          label="หมดอายุแล้ว"
          value={fmtNumber(expired.length)}
          unit="ชิ้น"
          accent="danger"
          colorValue
          hint="ครบ 3 เดือนนับจากวันขึ้นทะเบียน"
        />
      </div>
      <FilterBar
        basePath="/equipment"
        tagCounts={compact ? { categoryId: Object.fromEntries(allCategories.map((c) => [c.id, { count: categoryCount.get(c.id) ?? 0 }])) } : undefined}
      >
        <FilterInput
          label="รหัส ชื่อ หรือ Serial"
          name="q"
          defaultValue={param(sp, "q")}
          placeholder="เช่น EQ-2026-0001"
        />
        <FilterSelect
          label="ประเภทอุปกรณ์"
          name="categoryId"
          defaultValue={categoryId}
          options={opts.equipmentCategories}
        />
        <FilterSelect
          label="สถานะ"
          name="status"
          defaultValue={param(sp, "status")}
          allLabel="ทั้งหมด (ยกเว้นเลิกใช้งาน)"
          options={[
            {
              value: "UNAVAILABLE_GROUP",
              label: "ไม่พร้อมใช้งาน (ซ่อม/เสีย/สูญหาย)",
            },
            ...Object.entries(EQUIPMENT_STATUS).map(([value, s]) => ({
              value,
              label: s.label,
            })),
          ]}
        />
        <FilterSelect
          label="ประกัน"
          name="warranty"
          defaultValue={param(sp, "warranty")}
          allLabel="ทั้งหมด"
          options={[{ value: "soon", label: "ใกล้หมดประกัน (30 วัน)" }]}
        />
        <FilterSelect
          label="สถานที่จัดเก็บ"
          name="locationId"
          defaultValue={param(sp, "locationId")}
          options={opts.locations}
        />
        <FilterSelect
          label="ผู้รับผิดชอบ"
          name="custodianId"
          defaultValue={param(sp, "custodianId")}
          options={opts.users}
        />
        <FilterInput
          label="ขึ้นทะเบียนตั้งแต่"
          name="from"
          type="date"
          defaultValue={param(sp, "from")}
        />
        <FilterInput
          label="ถึงวันที่"
          name="to"
          type="date"
          defaultValue={param(sp, "to")}
        />
        <MonthYearFilter month={month} year={year} years={yearOptions()} />
      </FilterBar>
      <div
        className={
          compact
            ? "min-w-0"
            : "grid items-start gap-4 xl:grid-cols-[minmax(0,1fr)_21rem]"
        }
      >
        <div className="min-w-0">
          <DataTable
            columns={columns}
            rows={result.items}
            rowKey={(e) => e.id}
            group={
              byCategory
                ? (e) => ({
                    key: e.categoryId,
                    label: (
                      <>
                        {e.category.name}{" "}
                        <span className="font-normal text-muted">· {fmtNumber(categoryCount.get(e.categoryId) ?? 0)} รายการ</span>
                      </>
                    ),
                  })
                : undefined
            }
            rowHref={(e) => (compact ? `/equipment/${e.id}` : selectHref(e.id))}
            rowClassName={(e) =>
              !compact && e.id === picked?.id ? "bg-brand-soft" : undefined
            }
            empty={
              <EmptyState
                title={
                  filtered ? "ไม่พบอุปกรณ์ที่ตรงกับตัวกรอง" : "ยังไม่มีอุปกรณ์ในทะเบียน"
                }
                description={
                  filtered
                    ? "ลองเปลี่ยนหรือล้างตัวกรอง (หากเลือกเดือน ระบบจะใช้เดือนแทนช่วงวันที่)"
                    : undefined
                }
                action={
                  !filtered && can(actor, "equipment:write") ? (
                    <ButtonLink href="/equipment/new">เพิ่มอุปกรณ์</ButtonLink>
                  ) : undefined
                }
              />
            }
          />
          <Pagination
            basePath="/equipment"
            params={Object.fromEntries(query)}
            page={result.page}
            totalPages={result.totalPages}
            total={result.total}
            pageSize={result.pageSize}
          />
        </div>
        {!compact && (
          <aside className="no-print flex min-w-0 flex-col gap-4 xl:sticky xl:top-20">
            {picked && (
              <section
                className="card spot overflow-hidden"
                aria-label="ข้อมูลอุปกรณ์ที่เลือก"
              >
                <h2 className="flex items-center gap-2 border-b border-line px-4 py-3 text-[15px] font-semibold">
                  <Icon name="eye" size={16} className="text-brand" />{" "}
                  ข้อมูลอุปกรณ์เจาะลึก
                </h2>
                {picked.images[0] && (
                  <div className="relative">
                    {/* eslint-disable-next-line @next/next/no-img-element -- served by the permission-checked attachments API */}
                    <img
                      src={`/api/attachments/${picked.images[0].attachmentId}`}
                      alt={picked.name}
                      className="aspect-video w-full object-cover"
                    />
                  </div>
                )}
                <div className="p-4">
                  <p className="font-mono text-xs font-semibold text-brand-ink">
                    {picked.code}
                  </p>
                  <h3 className="mt-0.5 text-lg font-bold leading-snug text-fg">
                    {picked.name}
                  </h3>
                  <div className="mt-1.5 flex flex-wrap gap-1.5">
                    <StatusBadge map={EQUIPMENT_STATUS} value={picked.status} />
                    {picked.status !== "RETIRED" &&
                      equipmentHasExpired(picked.registeredAt) && (
                        <Badge tone="danger">หมดอายุ</Badge>
                      )}
                  </div>
                  <dl className="mt-3 grid grid-cols-2 gap-x-3 gap-y-2.5 rounded-lg border border-line bg-surface p-3 text-[12.5px]">
                    {[
                      ["ประเภท", picked.category.name],
                      ["Serial No.", picked.serialNumber],
                      [
                        "ยี่ห้อ / รุ่น",
                        [picked.brand, picked.model].filter(Boolean).join(" "),
                      ],
                      [
                        "ผู้จำหน่าย",
                        picked.supplierId
                          ? supplier.get(picked.supplierId)
                          : null,
                      ],
                      ["วันขึ้นทะเบียน", fmtDay(picked.registeredAt)],
                      [
                        "วันหมดอายุ",
                        fmtDay(equipmentExpiryDate(picked.registeredAt)),
                      ],
                      [
                        "รับประกันถึง",
                        picked.warrantyUntil
                          ? fmtDay(picked.warrantyUntil)
                          : null,
                      ],
                      [
                        "ผู้รับผิดชอบ",
                        picked.custodianId
                          ? user.get(picked.custodianId)
                          : null,
                      ],
                      [
                        "สถานที่จัดเก็บ",
                        picked.locationId ? loc.get(picked.locationId) : null,
                      ],
                    ].map(([k, v]) => (
                      <div key={k as string} className="min-w-0">
                        <dt className="text-[11px] text-muted">{k}</dt>
                        <dd className="break-words font-medium text-fg">
                          {v || "-"}
                        </dd>
                      </div>
                    ))}
                  </dl>
                  <div className="mt-3 grid grid-cols-2 gap-2">
                    <Link
                      href={`/equipment/${picked.id}`}
                      className={buttonClass("secondary")}
                    >
                      ดูประวัติทั้งหมด
                    </Link>
                    {picked.status !== "RETIRED" &&
                    can(actor, "maintenance:create") ? (
                      <Link
                        href={`/maintenance/new?equipmentId=${picked.id}`}
                        className={buttonClass("primary")}
                      >
                        แจ้งซ่อม
                      </Link>
                    ) : (
                      <span />
                    )}
                  </div>
                </div>
              </section>
            )}
            <section className="card spot p-4">
              <h2 className="flex items-center justify-between gap-2 text-[15px] font-semibold">
                <span className="flex items-center gap-2">
                  <Icon name="bell" size={16} className="text-danger" />{" "}
                  อุปกรณ์หมดอายุ
                </span>
                <span className="text-xs font-medium text-muted">
                  {fmtNumber(expired.length)} รายการ
                </span>
              </h2>
              {expired.length === 0 ? (
                <p className="mt-3 text-sm text-muted">ยังไม่มีอุปกรณ์หมดอายุ</p>
              ) : (
                <ul className="mt-2 divide-y divide-line/70">
                  {expired.slice(0, 5).map((e) => (
                    <li key={e.id} className="py-2">
                      <Link href={`/equipment/${e.id}`} className="group block">
                        <span className="block truncate text-[13px] font-medium text-fg group-hover:text-brand-ink">
                          {e.name}
                        </span>
                        <span className="block text-[11.5px] text-muted">
                          <span className="font-mono">{e.code}</span> · หมดอายุ{" "}
                          {fmtDay(equipmentExpiryDate(e.registeredAt))}
                        </span>
                      </Link>
                    </li>
                  ))}
                </ul>
              )}
            </section>
          </aside>
        )}
      </div>
    </>
  );
}
