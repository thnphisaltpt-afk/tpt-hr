import type { Metadata } from "next";
import Link from "next/link";
import { StatusBadge } from "@/components/ui/badge";
import { Kpi } from "@/components/ui/command";
import { DataTable, type Column } from "@/components/ui/data-table";
import { EmptyState } from "@/components/ui/empty-state";
import { FilterBar, FilterSelect, MonthYearFilter } from "@/components/ui/filter-bar";
import { Notice, PageHeader } from "@/components/ui/page-header";
import { requireActor } from "@/lib/auth/current";
import { can } from "@/lib/authz";
import { fmtDay, fmtMoney, fmtMonth, fmtNumber } from "@/lib/format";
import { param, toQuery, yearOptions, type SearchParams } from "@/lib/search-params";
import { DEPRECIATION_STATUS } from "@/lib/status-labels";
import { tzParts } from "@/lib/time";
import { equipmentDepreciation, SALVAGE, type EquipmentDepRow } from "@/services/equipment-depreciation";
import { UsefulLifeForm } from "./useful-life-form";

export const metadata: Metadata = { title: "ค่าเสื่อมอุปกรณ์" };

/** Equipment depreciation by month (v1.35): cost, this month's charge, accumulated and book value, per category. */
export default async function EquipmentDepreciationPage({ searchParams }: { searchParams: Promise<SearchParams> }) {
  const actor = await requireActor("expense:read");
  const sp = await searchParams;
  const now = tzParts(new Date());
  const month = Number(param(sp, "month")) || now.month;
  const year = Number(param(sp, "year")) || now.year;
  const categoryId = param(sp, "categoryId");
  const [all, view] = await Promise.all([
    equipmentDepreciation({ year, month }),
    categoryId ? equipmentDepreciation({ year, month, categoryId }) : null,
  ]);
  const d = view ?? all;
  const count = new Map<string, number>();
  for (const r of all.rows) count.set(r.categoryId, (count.get(r.categoryId) ?? 0) + 1);
  const rows = [...d.rows].sort((a, b) => a.category.localeCompare(b.category, "th") || a.code.localeCompare(b.code));
  const perCat = new Map<string, { n: number; charge: number; book: number }>();
  for (const r of rows) {
    const c = perCat.get(r.categoryId) ?? { n: 0, charge: 0, book: 0 };
    perCat.set(r.categoryId, { n: c.n + 1, charge: c.charge + r.charge, book: c.book + (r.missing ? 0 : r.book) });
  }
  const q = toQuery(sp);
  q.set("month", String(month));
  q.set("year", String(year));

  const columns: Column<EquipmentDepRow>[] = [
    {
      header: "รหัสอุปกรณ์",
      className: "whitespace-nowrap",
      cell: (r) => (
        <Link href={`/equipment/${r.id}`} className="font-mono hover:underline">
          {r.code}
        </Link>
      ),
    },
    { header: "ชื่ออุปกรณ์", className: "min-w-[10rem]", cell: (r) => <span className="font-medium">{r.name}</span> },
    { header: "เริ่มคิด", className: "whitespace-nowrap", cell: (r) => fmtDay(r.start), hideBelow: "lg" },
    { header: "อายุ (ปี)", align: "right", cell: (r) => r.years ?? "-", hideBelow: "md" },
    { header: "ราคาทุน", align: "right", cell: (r) => (r.cost ? fmtMoney(r.cost) : "-") },
    { header: `ค่าเสื่อม ${fmtMonth(year, month)}`, align: "right", cell: (r) => (r.missing ? "-" : fmtMoney(r.charge)) },
    { header: "ค่าเสื่อมสะสม", align: "right", cell: (r) => (r.missing ? "-" : fmtMoney(r.accumulated)), hideBelow: "lg" },
    { header: "มูลค่าคงเหลือ", align: "right", cell: (r) => (r.missing ? "-" : fmtMoney(r.book)) },
    {
      header: "สถานะ",
      cell: (r) =>
        r.missing ? (
          <span className="text-xs text-warning">{r.missing === "price" ? "ไม่มีราคาทุน" : "ประเภทนี้ยังไม่ตั้งอายุ"}</span>
        ) : (
          <StatusBadge map={DEPRECIATION_STATUS} value={r.status} />
        ),
    },
  ];

  return (
    <>
      <PageHeader
        title="ค่าเสื่อมอุปกรณ์"
        description={`มูลค่าอุปกรณ์และค่าเสื่อมแบบเส้นตรง ณ สิ้นเดือน ${fmtMonth(year, month)}`}
        help={`ราคาทุน = ราคาซื้อในทะเบียนอุปกรณ์ · เริ่มคิดจากวันที่ซื้อ (ไม่มีใช้วันขึ้นทะเบียน) · อายุการใช้งานตั้งตามประเภทอุปกรณ์ · มูลค่าซาก ${SALVAGE} บาท · อุปกรณ์ที่เลิกใช้หยุดคิดตั้งแต่วันที่เลิกใช้ · เป็นตัวเลขเพื่อการบริหาร บัญชีภาษียังเป็นของฝ่ายบัญชี`}
      />
      <div className="mb-4 grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Kpi label="ราคาทุนรวม" value={fmtMoney(d.totals.cost)} unit="บาท" hint="เฉพาะรายการที่ข้อมูลครบ" />
        <Kpi label={`ค่าเสื่อม ${fmtMonth(year, month)}`} value={fmtMoney(d.totals.charge)} unit="บาท" accent="warning" />
        <Kpi label="ค่าเสื่อมสะสม" value={fmtMoney(d.totals.accumulated)} unit="บาท" />
        <Kpi label="มูลค่าคงเหลือ" value={fmtMoney(d.totals.book)} unit="บาท" accent="success" />
      </div>
      {(d.incomplete.price > 0 || d.incomplete.life > 0) && (
        <div className="mb-4">
        <Notice tone="warning">
          ข้อมูลไม่ครบ {fmtNumber(d.incomplete.price + d.incomplete.life)} รายการ — ไม่มีราคาทุน {fmtNumber(d.incomplete.price)} รายการ (ใส่ราคาซื้อในหน้าแก้ไขอุปกรณ์ หรือนำเข้าจาก Excel) · ประเภทที่ยังไม่ตั้งอายุการใช้งาน {fmtNumber(d.incomplete.life)} รายการ (ตั้งได้ด้านล่าง)
        </Notice>
        </div>
      )}
      <FilterBar
        basePath="/equipment-depreciation"
        tagCounts={{ categoryId: Object.fromEntries(all.categories.map((c) => [c.id, { count: count.get(c.id) ?? 0 }])) }}
      >
        <MonthYearFilter month={month} year={year} years={yearOptions()} />
        <FilterSelect
          label="ประเภทอุปกรณ์"
          name="categoryId"
          defaultValue={categoryId}
          options={all.categories.map((c) => ({ value: c.id, label: c.name }))}
        />
      </FilterBar>
      <DataTable
        columns={columns}
        rows={rows}
        rowKey={(r) => r.id}
        rowHref={(r) => `/equipment/${r.id}`}
        group={
          categoryId
            ? undefined
            : (r) => {
                const c = perCat.get(r.categoryId)!;
                return {
                  key: r.categoryId,
                  label: (
                    <>
                      {r.category}{" "}
                      <span className="font-normal text-muted">
                        · {fmtNumber(c.n)} รายการ · ค่าเสื่อมเดือนนี้ {fmtMoney(c.charge)} · คงเหลือ {fmtMoney(c.book)} บาท
                        {r.years ? ` · อายุ ${r.years} ปี` : " · ยังไม่ตั้งอายุ"}
                      </span>
                    </>
                  ),
                };
              }
        }
        empty={<EmptyState title="ยังไม่มีอุปกรณ์ในเดือนนี้" description="อุปกรณ์ที่ซื้อหลังสิ้นเดือนที่เลือกจะยังไม่แสดง" />}
      />
      {can(actor, "settings:manage") && (
        <section className="card mt-6 p-4">
          <h2 className="text-[15px] font-semibold">อายุการใช้งานตามประเภทอุปกรณ์</h2>
          <p className="mt-0.5 text-sm text-muted">ใช้คิดค่าเสื่อมทุกชิ้นในประเภทนั้น เว้นว่าง = ไม่คิดค่าเสื่อม (เช่น เครื่องมือราคาถูก)</p>
          <UsefulLifeForm categories={all.categories.filter((c) => c.isActive || c.usefulLifeYears).map((c) => ({ id: c.id, name: c.name, years: c.usefulLifeYears }))} />
        </section>
      )}
    </>
  );
}
