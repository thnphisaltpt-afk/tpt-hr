import { FilterBar, FilterInput, FilterSelect, MonthYearFilter } from "@/components/ui/filter-bar";
import { fmtMonth } from "@/lib/format";
import { masterOptions } from "@/lib/options";
import { param, selectedMonth, yearOptions, type SearchParams } from "@/lib/search-params";
import { STOCK_TX_TYPE } from "@/lib/status-labels";
import { prisma } from "@/lib/db";
import { EXPENSE_TYPE_LABEL } from "@/services/expense";
import type { FilterKey, ReportDef } from "@/services/reports";

/** Renders exactly the filters a report declares; values are plain query params (shared with print/CSV). */
export async function ReportFilters({ def, sp }: { def: ReportDef; sp: SearchParams }) {
  const [opts, matCats] = await Promise.all([masterOptions(), prisma.materialCategory.findMany({ where: { isActive: true }, orderBy: { name: "asc" } })]);
  const has = (k: FilterKey) => def.filters.includes(k);
  const month = Number(param(sp, "month")) || undefined;
  const year = Number(param(sp, "year")) || undefined;
  const forced = has("month") ? selectedMonth(sp) : null;

  return (
    <FilterBar basePath={`/reports/${def.key}`}>
      {has("q") && <FilterInput label="ค้นหา (รหัส ชื่อ เลขที่เอกสาร)" name="q" defaultValue={param(sp, "q")} />}
      {has("month") && <MonthYearFilter month={forced!.month} year={forced!.year} years={yearOptions()} />}
      {has("date") && (
        <>
          <FilterInput label={`${def.dateField ?? "วันที่"} ตั้งแต่`} name="from" type="date" defaultValue={param(sp, "from")} />
          <FilterInput label="ถึงวันที่" name="to" type="date" defaultValue={param(sp, "to")} />
          <MonthYearFilter month={month} year={year} years={yearOptions()} />
        </>
      )}
      {has("status") && def.statusOptions && <FilterSelect label="สถานะ" name="status" defaultValue={param(sp, "status")} options={def.statusOptions} />}
      {has("equipmentCategory") && <FilterSelect label="ประเภทอุปกรณ์" name="categoryId" defaultValue={param(sp, "categoryId")} options={opts.equipmentCategories} />}
      {has("materialCategory") && <FilterSelect label="ประเภทวัสดุ" name="categoryId" defaultValue={param(sp, "categoryId")} options={matCats.map((c) => ({ value: c.id, label: c.name }))} />}
      {has("location") && <FilterSelect label="สถานที่" name="locationId" defaultValue={param(sp, "locationId")} options={opts.locations} />}
      {has("supplier") && <FilterSelect label="ผู้จำหน่าย" name="supplierId" defaultValue={param(sp, "supplierId")} options={opts.suppliers} />}
      {has("department") && <FilterSelect label="แผนก" name="departmentId" defaultValue={param(sp, "departmentId")} options={opts.departments} />}
      {has("txType") && <FilterSelect label="ประเภทธุรกรรม" name="txType" defaultValue={param(sp, "txType")} options={Object.entries(STOCK_TX_TYPE).map(([value, s]) => ({ value, label: s.label }))} />}
      {has("expenseType") && (
        <FilterSelect label="ประเภทค่าใช้จ่าย" name="expenseType" defaultValue={param(sp, "expenseType")} options={Object.entries(EXPENSE_TYPE_LABEL).map(([value, label]) => ({ value, label }))} />
      )}
      {has("kind") && (
        <FilterSelect
          label="ประเภทการตรวจนับ"
          name="kind"
          defaultValue={param(sp, "kind")}
          options={[
            { value: "MATERIAL", label: "วัสดุ" },
            { value: "EQUIPMENT", label: "อุปกรณ์" },
          ]}
        />
      )}
      {has("varianceOnly") && <FilterSelect label="แสดงรายการ" name="varianceOnly" defaultValue={param(sp, "varianceOnly")} allLabel="ทั้งหมด" options={[{ value: "1", label: "เฉพาะที่มีผลต่าง" }]} />}
    </FilterBar>
  );
}

/** Human-readable summary of the active filters, for page subtitles and the printed header. */
export async function describeFilters(def: ReportDef, sp: SearchParams): Promise<string> {
  const parts: string[] = [];
  const from = param(sp, "from");
  const to = param(sp, "to");
  const month = Number(param(sp, "month"));
  const year = Number(param(sp, "year"));
  if (def.filters.includes("month")) {
    const m = selectedMonth(sp);
    parts.push(`เดือน ${fmtMonth(m.year, m.month)}`);
  } else if (month && year) parts.push(`${def.dateField ?? "วันที่"}: ${fmtMonth(year, month)}`);
  else if (from || to) parts.push(`${def.dateField ?? "วันที่"}: ${from ?? "…"} ถึง ${to ?? "…"}`);
  const status = param(sp, "status");
  if (status) parts.push(`สถานะ: ${def.statusOptions?.find((o) => o.value === status)?.label ?? status}`);
  const q = param(sp, "q");
  if (q) parts.push(`ค้นหา: “${q}”`);
  const lookups: [string, () => Promise<{ name: string } | null>][] = [
    ["categoryId", async () => (await prisma.equipmentCategory.findUnique({ where: { id: param(sp, "categoryId")! } })) ?? (await prisma.materialCategory.findUnique({ where: { id: param(sp, "categoryId")! } }))],
    ["locationId", () => prisma.location.findUnique({ where: { id: param(sp, "locationId")! } })],
    ["supplierId", () => prisma.supplier.findUnique({ where: { id: param(sp, "supplierId")! } })],
    ["departmentId", () => prisma.department.findUnique({ where: { id: param(sp, "departmentId")! } })],
  ];
  for (const [k, fn] of lookups) if (param(sp, k)) parts.push((await fn())?.name ?? "");
  const tx = param(sp, "txType");
  if (tx) parts.push(STOCK_TX_TYPE[tx]?.label ?? tx);
  const et = param(sp, "expenseType") as keyof typeof EXPENSE_TYPE_LABEL | undefined;
  if (et) parts.push(EXPENSE_TYPE_LABEL[et] ?? et);
  const kind = param(sp, "kind");
  if (kind) parts.push(kind === "EQUIPMENT" ? "ตรวจนับอุปกรณ์" : "ตรวจนับวัสดุ");
  if (param(sp, "varianceOnly") === "1") parts.push("เฉพาะที่มีผลต่าง");
  return parts.filter(Boolean).join(" · ") || "ไม่มีตัวกรอง (ข้อมูลทั้งหมด)";
}
