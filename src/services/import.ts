import { writeAudit, recordStatus } from "@/lib/audit";
import { closedThrough } from "@/lib/period";
import { assertCan, type Actor } from "@/lib/authz";
import { prisma, type Tx } from "@/lib/db";
import { money, qty } from "@/lib/decimal";
import { nextFreeCode } from "@/lib/docnumber";
import { invalid } from "@/lib/errors";
import { addMonths } from "@/lib/equipment-pm";
import type { Permission } from "@/lib/permissions";
import { todayDateOnly } from "@/lib/vehicle-reminders";
import { cellDate, readXlsx, writeXlsx } from "@/lib/xlsx";

/**
 * Import from Excel (นำเข้าจาก Excel): download a template, fill it in, upload it, check the preview, confirm.
 * Each row either creates a new record or updates the one it matches (material by code, equipment by code + name,
 * vehicle by plate). Names of master data (category, unit, shop, location, department, person) are matched by name
 * or code. Nothing is saved while any row has an error, and everything is saved in one transaction.
 * Stock quantities are never imported — balances change only through receipts, issues and stocktakes.
 */
export type ImportKind = "materials" | "equipment" | "vehicles" | "fuel";
const MAX_ROWS = 2000;

interface Col {
  key: string;
  header: string;
  required?: boolean;
  hint: string;
  width: number;
}

export const IMPORT_KINDS: Record<
  ImportKind,
  { title: string; permission: Permission; cols: Col[]; match: string }
> = {
  materials: {
    title: "วัสดุสิ้นเปลือง",
    permission: "material:write",
    match:
      "รหัสวัสดุตรงกับที่มีอยู่ = อัปเดต (ขั้นต่ำ ราคา ร้าน ที่เก็บ หมายเหตุ) · ว่างหรือรหัสใหม่ = เพิ่มใหม่",
    cols: [
      {
        key: "code",
        header: "รหัสวัสดุ",
        hint: "เว้นว่าง = ออกรหัสอัตโนมัติ",
        width: 16,
      },
      { key: "name", header: "ชื่อวัสดุ", required: true, hint: "", width: 34 },
      {
        key: "category",
        header: "ประเภท",
        required: true,
        hint: "ชื่อประเภทวัสดุในระบบ",
        width: 20,
      },
      {
        key: "unit",
        header: "หน่วยนับ",
        required: true,
        hint: "เช่น ชิ้น กล่อง ม้วน",
        width: 12,
      },
      { key: "minQuantity", header: "ขั้นต่ำ", hint: "ตัวเลข", width: 10 },
      {
        key: "unitPrice",
        header: "ราคา/หน่วย (บาท)",
        hint: "ไม่รวม VAT",
        width: 16,
      },
      {
        key: "supplier",
        header: "ร้านประจำ",
        hint: "ชื่อหรือรหัสผู้จำหน่าย",
        width: 28,
      },
      { key: "location", header: "ที่เก็บ", hint: "ชื่อหรือรหัสจุดจัดเก็บ", width: 18 },
      { key: "note", header: "หมายเหตุ", hint: "", width: 24 },
    ],
  },
  equipment: {
    title: "ทะเบียนอุปกรณ์",
    permission: "equipment:write",
    match: "รหัสและชื่อตรงกับที่มีอยู่ = อัปเดต · ไม่ตรง = ขึ้นทะเบียนใหม่ (สถานะพร้อมใช้งาน)",
    cols: [
      {
        key: "code",
        header: "รหัสอุปกรณ์",
        hint: "เว้นว่าง = ออกรหัสอัตโนมัติ",
        width: 16,
      },
      { key: "name", header: "ชื่ออุปกรณ์", required: true, hint: "", width: 30 },
      {
        key: "category",
        header: "ประเภท",
        required: true,
        hint: "ชื่อประเภทอุปกรณ์ในระบบ",
        width: 18,
      },
      { key: "brand", header: "ยี่ห้อ", hint: "", width: 14 },
      { key: "model", header: "รุ่น", hint: "", width: 14 },
      { key: "serialNumber", header: "Serial Number", hint: "", width: 16 },
      {
        key: "registeredAt",
        header: "วันที่ขึ้นทะเบียน",
        required: true,
        hint: "วว/ดด/ปปปป (พ.ศ. หรือ ค.ศ.)",
        width: 16,
      },
      { key: "purchasedAt", header: "วันที่ซื้อ", hint: "วว/ดด/ปปปป", width: 14 },
      { key: "purchasePrice", header: "ราคาซื้อ (บาท)", hint: "", width: 14 },
      { key: "location", header: "ที่เก็บ", hint: "ชื่อหรือรหัสจุดจัดเก็บ", width: 16 },
      { key: "department", header: "แผนก", hint: "ชื่อหรือรหัสแผนก", width: 16 },
      {
        key: "custodian",
        header: "ผู้รับผิดชอบ",
        hint: "ชื่อ-นามสกุลหรือชื่อผู้ใช้",
        width: 18,
      },
      {
        key: "pmEveryMonths",
        header: "บำรุงรักษาทุก (เดือน)",
        hint: "ตัวเลข เว้นว่างได้",
        width: 14,
      },
      {
        key: "nextPmAt",
        header: "บำรุงรักษาครั้งถัดไป",
        hint: "วว/ดด/ปปปป",
        width: 16,
      },
      { key: "note", header: "หมายเหตุ", hint: "", width: 22 },
    ],
  },
  vehicles: {
    title: "ทะเบียนรถยนต์",
    permission: "vehicle:manage",
    match: "ทะเบียนรถตรงกับที่มีอยู่ = อัปเดต · ไม่ตรง = เพิ่มรถใหม่",
    cols: [
      {
        key: "plateNo",
        header: "ทะเบียนรถ",
        required: true,
        hint: "เช่น 1กข 1234",
        width: 14,
      },
      { key: "province", header: "จังหวัด", hint: "", width: 16 },
      { key: "brand", header: "ยี่ห้อ", hint: "", width: 14 },
      { key: "model", header: "รุ่น", hint: "", width: 16 },
      {
        key: "vehicleType",
        header: "ประเภทรถ",
        hint: "เช่น รถกระบะ รถตู้",
        width: 12,
      },
      { key: "fuelType", header: "ชนิดน้ำมัน", hint: "เช่น ดีเซล", width: 12 },
      { key: "color", header: "สี", hint: "", width: 10 },
      { key: "year", header: "ปีรถ (ค.ศ.)", hint: "", width: 10 },
      {
        key: "department",
        header: "หน่วยงานที่ดูแล",
        hint: "ชื่อหรือรหัสแผนก",
        width: 16,
      },
      { key: "taxDueAt", header: "ภาษีหมดอายุ", hint: "วว/ดด/ปปปป", width: 14 },
      {
        key: "actDueAt",
        header: "พ.ร.บ. หมดอายุ",
        hint: "วว/ดด/ปปปป",
        width: 14,
      },
      {
        key: "insuranceDueAt",
        header: "ประกันหมดอายุ",
        hint: "วว/ดด/ปปปป",
        width: 14,
      },
      { key: "insurer", header: "บริษัทประกัน / ชั้น", hint: "", width: 18 },
      { key: "serviceEveryKm", header: "เช็กระยะทุก (กม.)", hint: "", width: 14 },
      {
        key: "nextServiceKm",
        header: "เช็กระยะครั้งถัดไป (กม.)",
        hint: "",
        width: 16,
      },
    ],
  },
  // v1.33: monthly fuel bills (e.g. the fleet-card statement) in one go.
  fuel: {
    title: "บิลน้ำมัน",
    permission: "vehicle:manage",
    match:
      "ทุกแถวเป็นบิลใหม่ (ไม่ผูกกับใบเบิกรถ) · บิลที่มีทะเบียนและเลขที่บิลเดียวกันอยู่แล้วจะถูกข้าม ไม่บันทึกซ้ำ",
    cols: [
      { key: "plateNo", header: "ทะเบียนรถ", required: true, hint: "ตรงกับทะเบียนในระบบ", width: 14 },
      { key: "filledAt", header: "วันที่เติม", required: true, hint: "วว/ดด/ปปปป", width: 14 },
      { key: "billNo", header: "เลขที่บิล", hint: "ใช้กันบันทึกซ้ำ", width: 16 },
      { key: "liters", header: "จำนวนลิตร", required: true, hint: "", width: 12 },
      { key: "amount", header: "จำนวนเงิน (บาท)", required: true, hint: "", width: 14 },
      { key: "station", header: "สถานีบริการ", hint: "", width: 20 },
      { key: "mileage", header: "เลขไมล์", hint: "", width: 12 },
      { key: "note", header: "หมายเหตุ", hint: "", width: 24 },
    ],
  },
};

export const isImportKind = (k: string): k is ImportKind => k in IMPORT_KINDS;

/** The template: header row, a hint row (deleted rows are fine), and the current records so it doubles as an export. */
export async function importTemplate(actor: Actor, kind: ImportKind) {
  const def = IMPORT_KINDS[kind];
  assertCan(actor, def.permission);
  const ymd = (d: Date | null) =>
    d
      ? `${String(d.getUTCDate()).padStart(2, "0")}/${String(d.getUTCMonth() + 1).padStart(2, "0")}/${d.getUTCFullYear() + 543}`
      : "";
  let data: (string | number | null)[][] = [];
  if (kind === "materials") {
    const rows = await prisma.material.findMany({
      where: { status: "ACTIVE", reuseOfId: null },
      orderBy: { code: "asc" },
      include: { category: true, unit: true },
    });
    const sup = new Map(
      (await prisma.supplier.findMany()).map((s) => [s.id, s.name]),
    );
    const loc = new Map(
      (await prisma.location.findMany()).map((l) => [l.id, l.name]),
    );
    data = rows.map((m) => [
      m.code,
      m.name,
      m.category.name,
      m.unit.name,
      Number(m.minQuantity),
      Number(m.unitPrice),
      m.mainSupplierId ? (sup.get(m.mainSupplierId) ?? "") : "",
      m.locationId ? (loc.get(m.locationId) ?? "") : "",
      m.note ?? "",
    ]);
  } else if (kind === "equipment") {
    const rows = await prisma.equipment.findMany({
      where: { status: { not: "RETIRED" } },
      orderBy: [{ code: "asc" }, { name: "asc" }],
      include: { category: true },
    });
    const loc = new Map(
      (await prisma.location.findMany()).map((l) => [l.id, l.name]),
    );
    const dep = new Map(
      (await prisma.department.findMany()).map((d) => [d.id, d.name]),
    );
    const usr = new Map(
      (
        await prisma.user.findMany({ select: { id: true, fullName: true } })
      ).map((u) => [u.id, u.fullName]),
    );
    data = rows.map((e) => [
      e.code,
      e.name,
      e.category.name,
      e.brand ?? "",
      e.model ?? "",
      e.serialNumber ?? "",
      ymd(e.registeredAt),
      ymd(e.purchasedAt),
      e.purchasePrice != null ? Number(e.purchasePrice) : "",
      e.locationId ? (loc.get(e.locationId) ?? "") : "",
      e.departmentId ? (dep.get(e.departmentId) ?? "") : "",
      e.custodianId ? (usr.get(e.custodianId) ?? "") : "",
      e.pmEveryMonths ?? "",
      ymd(e.nextPmAt),
      e.note ?? "",
    ]);
  } else if (kind === "fuel") {
    data = []; // new bills only; the plates in the system are listed on the import page
  } else {
    const rows = await prisma.vehicle.findMany({
      orderBy: { plateNo: "asc" },
      include: { department: true },
    });
    data = rows.map((v) => [
      v.plateNo,
      v.province ?? "",
      v.brand ?? "",
      v.model ?? "",
      v.vehicleType ?? "",
      v.fuelType ?? "",
      v.color ?? "",
      v.year ?? "",
      v.department?.name ?? "",
      ymd(v.taxDueAt),
      ymd(v.actDueAt),
      ymd(v.insuranceDueAt),
      v.insurer ?? "",
      v.serviceEveryKm ?? "",
      v.nextServiceKm ?? "",
    ]);
  }
  const header = def.cols.map((c) => `${c.header}${c.required ? " *" : ""}`);
  const hints = def.cols.map((c) => c.hint || null);
  return writeXlsx([
    {
      name: def.title,
      rows: [header, hints, ...data],
      widths: def.cols.map((c) => c.width),
      boldRows: [0],
    },
  ]);
}

/* ------------------------------------------------------------------ preview / apply */

export interface PlanRow {
  row: number;
  action: "create" | "update" | "same" | "error";
  label: string;
  errors: string[];
  changes: string[];
}

interface Lookups {
  find(
    kind:
      | "materialCategory"
      | "equipmentCategory"
      | "unit"
      | "supplier"
      | "location"
      | "department"
      | "user",
    text: string,
  ): string | null | "MISSING";
}

async function lookups(db: Tx | typeof prisma): Promise<Lookups> {
  const [mc, ec, un, su, lo, de, us] = await Promise.all([
    db.materialCategory.findMany({
      select: { id: true, code: true, name: true },
    }),
    db.equipmentCategory.findMany({
      select: { id: true, code: true, name: true },
    }),
    db.unit.findMany({ select: { id: true, code: true, name: true } }),
    db.supplier.findMany({ select: { id: true, code: true, name: true } }),
    db.location.findMany({ select: { id: true, code: true, name: true } }),
    db.department.findMany({ select: { id: true, code: true, name: true } }),
    db.user.findMany({
      where: { isActive: true },
      select: { id: true, username: true, fullName: true },
    }),
  ]);
  const norm = (s: string) => s.trim().toLowerCase().replace(/\s+/g, " ");
  const index = (rows: { id: string; keys: string[] }[]) => {
    const m = new Map<string, string>();
    for (const r of rows) for (const k of r.keys) if (k) m.set(norm(k), r.id);
    return m;
  };
  const maps = {
    materialCategory: index(
      mc.map((r) => ({ id: r.id, keys: [r.code, r.name] })),
    ),
    equipmentCategory: index(
      ec.map((r) => ({ id: r.id, keys: [r.code, r.name] })),
    ),
    unit: index(un.map((r) => ({ id: r.id, keys: [r.code, r.name] }))),
    supplier: index(su.map((r) => ({ id: r.id, keys: [r.code, r.name] }))),
    location: index(
      lo.map((r) => ({
        id: r.id,
        keys: [r.code, r.name, `${r.code} · ${r.name}`],
      })),
    ),
    department: index(de.map((r) => ({ id: r.id, keys: [r.code, r.name] }))),
    user: index(us.map((r) => ({ id: r.id, keys: [r.username, r.fullName] }))),
  };
  return {
    find: (kind, text) =>
      !text.trim() ? null : (maps[kind].get(norm(text)) ?? "MISSING"),
  };
}

const LABEL = {
  materialCategory: "ประเภทวัสดุ",
  equipmentCategory: "ประเภทอุปกรณ์",
  unit: "หน่วยนับ",
  supplier: "ร้าน/ผู้จำหน่าย",
  location: "จุดจัดเก็บ",
  department: "แผนก",
  user: "ผู้ใช้",
} as const;

/** Parse the uploaded workbook into rows keyed by column (header row found by its first column title). */
function sheetRows(kind: ImportKind, buf: Buffer) {
  const def = IMPORT_KINDS[kind];
  const all = readXlsx(buf);
  const strip = (s: string) => s.replace(/\*/g, "").trim();
  const headerAt = all.findIndex(
    (r) => r.length && strip(r[0] ?? "") === def.cols[0].header,
  );
  if (headerAt < 0)
    throw invalid(
      `ไม่พบหัวตาราง “${def.cols[0].header}” · กรุณาใช้แบบฟอร์มที่ดาวน์โหลดจากหน้านี้`,
    );
  const header = all[headerAt].map(strip);
  const pos = def.cols.map((c) => header.indexOf(c.header));
  const missing = def.cols.filter((c, i) => c.required && pos[i] < 0);
  if (missing.length)
    throw invalid(`ไม่พบคอลัมน์ ${missing.map((c) => c.header).join(", ")}`);
  const hints = def.cols.map((c) => c.hint);
  const out: { row: number; v: Record<string, string> }[] = [];
  all.slice(headerAt + 1).forEach((r, i) => {
    const v = Object.fromEntries(
      def.cols.map((c, ci) => [
        c.key,
        pos[ci] >= 0 ? (r[pos[ci]] ?? "").trim() : "",
      ]),
    );
    const cells = def.cols.map((c) => v[c.key]);
    if (cells.every((x) => !x)) return;
    if (cells.every((x, ci) => !x || x === hints[ci])) return; // the hint row of the template
    out.push({ row: headerAt + 2 + i, v });
  });
  if (out.length > MAX_ROWS) throw invalid(`นำเข้าได้ครั้งละไม่เกิน ${MAX_ROWS} แถว`);
  if (!out.length) throw invalid("ไม่มีข้อมูลในไฟล์ (กรอกตั้งแต่แถวที่ 3 ลงไป)");
  return out;
}

const numOr = (
  s: string,
  errors: string[],
  label: string,
  opts: { int?: boolean; min?: number } = {},
) => {
  if (!s) return null;
  const n = Number(s.replace(/,/g, ""));
  if (
    !Number.isFinite(n) ||
    n < (opts.min ?? 0) ||
    (opts.int && !Number.isInteger(n))
  ) {
    errors.push(`${label} ไม่ถูกต้อง (“${s}”)`);
    return null;
  }
  return n;
};
const dateOr = (s: string, errors: string[], label: string) => {
  const d = cellDate(s);
  if (d === "INVALID") {
    errors.push(`${label} ไม่ถูกต้อง (“${s}”) ใช้รูปแบบ วว/ดด/ปปปป`);
    return null;
  }
  return d ? new Date(`${d}T00:00:00Z`) : null;
};
const ref = (
  lk: Lookups,
  kind: Parameters<Lookups["find"]>[0],
  s: string,
  errors: string[],
) => {
  const id = lk.find(kind, s);
  if (id === "MISSING") {
    errors.push(`ไม่พบ${LABEL[kind]} “${s}” ในระบบ`);
    return null;
  }
  return id;
};
/** Comparable form of a stored or imported value (dates by day, decimals by number). */
const cmpKey = (v: unknown) =>
  v == null || v === ""
    ? ""
    : v instanceof Date
      ? v.toISOString().slice(0, 10)
      : typeof v === "object" && "toString" in (v as object)
        ? String(Number(String(v)))
        : String(v);
/** Thai names of the fields shown in the preview's "changes" column. */
const FIELD: Record<string, string> = {
  categoryId: "ประเภท",
  brand: "ยี่ห้อ",
  model: "รุ่น",
  serialNumber: "Serial",
  registeredAt: "วันที่ขึ้นทะเบียน",
  purchasedAt: "วันที่ซื้อ",
  purchasePrice: "ราคาซื้อ",
  locationId: "ที่เก็บ",
  departmentId: "แผนก/หน่วยงาน",
  custodianId: "ผู้รับผิดชอบ",
  pmEveryMonths: "รอบบำรุงรักษา (เดือน)",
  nextPmAt: "บำรุงรักษาครั้งถัดไป",
  note: "หมายเหตุ",
  province: "จังหวัด",
  vehicleType: "ประเภทรถ",
  fuelType: "ชนิดน้ำมัน",
  color: "สี",
  year: "ปีรถ",
  taxDueAt: "ภาษีหมดอายุ",
  actDueAt: "พ.ร.บ. หมดอายุ",
  insuranceDueAt: "ประกันหมดอายุ",
  insurer: "บริษัทประกัน",
  serviceEveryKm: "เช็กระยะทุก (กม.)",
  nextServiceKm: "เช็กระยะครั้งถัดไป (กม.)",
};
const show = (v: unknown) =>
  v == null || v === ""
    ? "-"
    : v instanceof Date
      ? v.toISOString().slice(0, 10)
      : typeof v === "string" && /^c[a-z0-9]{20,}$/.test(v)
        ? "(เปลี่ยน)"
        : String(v);

interface Planned extends PlanRow {
  apply?: (tx: Tx, actor: Actor) => Promise<void>;
}

/** Check every row against the database and describe what would happen; `apply` does it (inside a transaction). */
async function plan(
  db: Tx | typeof prisma,
  kind: ImportKind,
  rows: { row: number; v: Record<string, string> }[],
): Promise<Planned[]> {
  const lk = await lookups(db);
  const out: Planned[] = [];
  const seen = new Set<string>();
  if (kind === "materials") {
    const existing = new Map(
      (
        await db.material.findMany({
          where: { code: { in: rows.map((r) => r.v.code).filter(Boolean) } },
        })
      ).map((m) => [m.code, m]),
    );
    for (const { row, v } of rows) {
      const errors: string[] = [];
      if (!v.name) errors.push("ไม่มีชื่อวัสดุ");
      if (v.code && seen.has(v.code)) errors.push(`รหัส ${v.code} ซ้ำในไฟล์`);
      if (v.code) seen.add(v.code);
      const ex = v.code ? existing.get(v.code) : undefined;
      const categoryId = ref(lk, "materialCategory", v.category, errors);
      const unitId = ref(lk, "unit", v.unit, errors);
      if (!ex && !categoryId && !errors.some((e) => e.includes("ประเภท")))
        errors.push("ไม่มีประเภท");
      if (!ex && !unitId && !errors.some((e) => e.includes("หน่วย")))
        errors.push("ไม่มีหน่วยนับ");
      const minQuantity = numOr(v.minQuantity, errors, "ขั้นต่ำ");
      const unitPrice = numOr(v.unitPrice, errors, "ราคา");
      const mainSupplierId = ref(lk, "supplier", v.supplier, errors);
      const locationId = ref(lk, "location", v.location, errors);
      const label = `${v.code || "(รหัสใหม่)"} ${v.name}`;
      if (errors.length) {
        out.push({ row, action: "error", label, errors, changes: [] });
        continue;
      }
      if (ex) {
        const patch: Record<string, unknown> = {};
        const changes: string[] = [];
        if (v.minQuantity && Number(ex.minQuantity) !== minQuantity)
          ((patch.minQuantity = qty(minQuantity!)),
            changes.push(`ขั้นต่ำ: ${Number(ex.minQuantity)} → ${minQuantity}`));
        if (v.unitPrice && Number(ex.unitPrice) !== unitPrice)
          ((patch.unitPrice = money(unitPrice!)),
            changes.push(`ราคา: ${Number(ex.unitPrice)} → ${unitPrice}`));
        if (v.supplier && ex.mainSupplierId !== mainSupplierId)
          ((patch.mainSupplierId = mainSupplierId),
            changes.push(`ร้านประจำ → ${v.supplier}`));
        if (v.location && ex.locationId !== locationId)
          ((patch.locationId = locationId),
            changes.push(`ที่เก็บ → ${v.location}`));
        if (v.note && v.note !== (ex.note ?? ""))
          ((patch.note = v.note), changes.push("หมายเหตุ"));
        const real = changes;
        out.push({
          row,
          action: real.length ? "update" : "same",
          label,
          errors,
          changes: real,
          apply: real.length
            ? async (tx, actor) => {
                await tx.material.update({
                  where: { id: ex.id },
                  data: { ...patch, updatedById: actor.id },
                });
                await writeAudit(tx, actor, {
                  action: "UPDATE",
                  module: "material",
                  refId: ex.id,
                  refDocNo: ex.code,
                  note: "นำเข้าจาก Excel",
                  newValue: patch,
                });
              }
            : undefined,
        });
      } else {
        out.push({
          row,
          action: "create",
          label,
          errors,
          changes: [
            `${v.category} · ${v.unit}${minQuantity != null ? ` · ขั้นต่ำ ${minQuantity}` : ""}${unitPrice != null ? ` · ${unitPrice} บาท` : ""}`,
          ],
          apply: async (tx, actor) => {
            const code =
              v.code ||
              (await nextFreeCode(
                tx,
                "MAT",
                async (c) =>
                  !!(await tx.material.findUnique({ where: { code: c } })),
              ));
            const m = await tx.material.create({
              data: {
                code,
                name: v.name,
                categoryId: categoryId!,
                unitId: unitId!,
                minQuantity: qty(minQuantity ?? 0),
                unitPrice: money(unitPrice ?? 0),
                mainSupplierId,
                locationId,
                note: v.note || null,
                createdById: actor.id,
                updatedById: actor.id,
              },
            });
            await writeAudit(tx, actor, {
              action: "CREATE",
              module: "material",
              refId: m.id,
              refDocNo: m.code,
              note: "นำเข้าจาก Excel",
              newValue: m,
            });
          },
        });
      }
    }
    return out;
  }

  if (kind === "equipment") {
    const existing = await db.equipment.findMany({
      where: { code: { in: rows.map((r) => r.v.code).filter(Boolean) } },
    });
    const byKey = new Map(existing.map((e) => [`${e.code}|${e.name}`, e]));
    for (const { row, v } of rows) {
      const errors: string[] = [];
      if (!v.name) errors.push("ไม่มีชื่ออุปกรณ์");
      const key = `${v.code}|${v.name}`;
      if (v.code && seen.has(key)) errors.push("รหัสและชื่อซ้ำในไฟล์");
      if (v.code) seen.add(key);
      const ex = v.code ? byKey.get(key) : undefined;
      const categoryId = ref(lk, "equipmentCategory", v.category, errors);
      if (!ex && !categoryId && !errors.some((e) => e.includes("ประเภท")))
        errors.push("ไม่มีประเภท");
      const registeredAt = dateOr(v.registeredAt, errors, "วันที่ขึ้นทะเบียน");
      if (
        !ex &&
        !registeredAt &&
        !errors.some((e) => e.startsWith("วันที่ขึ้นทะเบียน"))
      )
        errors.push("ไม่มีวันที่ขึ้นทะเบียน");
      const purchasedAt = dateOr(v.purchasedAt, errors, "วันที่ซื้อ");
      const purchasePrice = numOr(v.purchasePrice, errors, "ราคาซื้อ");
      const locationId = ref(lk, "location", v.location, errors);
      const departmentId = ref(lk, "department", v.department, errors);
      const custodianId = ref(lk, "user", v.custodian, errors);
      const pmEveryMonths = numOr(v.pmEveryMonths, errors, "รอบบำรุงรักษา", {
        int: true,
        min: 1,
      });
      const nextPm = dateOr(v.nextPmAt, errors, "บำรุงรักษาครั้งถัดไป");
      const label = `${v.code || "(รหัสใหม่)"} ${v.name}`;
      if (errors.length) {
        out.push({ row, action: "error", label, errors, changes: [] });
        continue;
      }
      const fields: Record<string, unknown> = {
        ...(categoryId ? { categoryId } : {}),
        ...(v.brand ? { brand: v.brand } : {}),
        ...(v.model ? { model: v.model } : {}),
        ...(v.serialNumber ? { serialNumber: v.serialNumber } : {}),
        ...(registeredAt ? { registeredAt } : {}),
        ...(purchasedAt ? { purchasedAt } : {}),
        ...(purchasePrice != null
          ? { purchasePrice: money(purchasePrice) }
          : {}),
        ...(locationId ? { locationId } : {}),
        ...(departmentId ? { departmentId } : {}),
        ...(custodianId ? { custodianId } : {}),
        ...(pmEveryMonths ? { pmEveryMonths } : {}),
        ...(nextPm
          ? { nextPmAt: nextPm }
          : pmEveryMonths && !ex?.nextPmAt
            ? { nextPmAt: addMonths(todayDateOnly(), pmEveryMonths) }
            : {}),
        ...(v.note ? { note: v.note } : {}),
      };
      if (ex) {
        const patch = Object.fromEntries(
          Object.entries(fields).filter(
            ([k, val]) =>
              cmpKey((ex as Record<string, unknown>)[k]) !== cmpKey(val),
          ),
        );
        const changes = Object.keys(patch).map(
          (k) =>
            `${FIELD[k] ?? k}: ${show((ex as Record<string, unknown>)[k])} → ${show(patch[k])}`,
        );
        out.push({
          row,
          action: changes.length ? "update" : "same",
          label,
          errors,
          changes,
          apply: changes.length
            ? async (tx, actor) => {
                await tx.equipment.update({
                  where: { id: ex.id },
                  data: { ...patch, updatedById: actor.id },
                });
                await writeAudit(tx, actor, {
                  action: "UPDATE",
                  module: "equipment",
                  refId: ex.id,
                  refDocNo: ex.code,
                  note: "นำเข้าจาก Excel",
                  newValue: patch,
                });
              }
            : undefined,
        });
      } else {
        out.push({
          row,
          action: "create",
          label,
          errors,
          changes: [`${v.category} · ขึ้นทะเบียน ${show(registeredAt)}`],
          apply: async (tx, actor) => {
            const code =
              v.code ||
              (await nextFreeCode(
                tx,
                "EQ",
                async (c) =>
                  !!(await tx.equipment.findFirst({ where: { code: c } })),
              ));
            const eq = await tx.equipment.create({
              data: {
                ...(fields as object),
                name: v.name,
                code,
                categoryId: categoryId!,
                registeredAt: registeredAt!,
                status: "AVAILABLE",
                createdById: actor.id,
                updatedById: actor.id,
              },
            });
            await recordStatus(
              tx,
              actor,
              "equipment",
              eq.id,
              null,
              "AVAILABLE",
              "ขึ้นทะเบียน (นำเข้าจาก Excel)",
            );
            await writeAudit(tx, actor, {
              action: "CREATE",
              module: "equipment",
              refId: eq.id,
              refDocNo: eq.code,
              note: "นำเข้าจาก Excel",
              newValue: eq,
            });
          },
        });
      }
    }
    return out;
  }

  if (kind === "fuel") {
    const closed = await closedThrough(db);
    const vehicles = new Map(
      (await db.vehicle.findMany({ select: { id: true, plateNo: true } })).map((x) => [x.plateNo.replace(/s+/g, ""), x]),
    );
    const bills = rows.map((r) => r.v.billNo).filter(Boolean);
    const existing = new Set(
      (await db.fuelRecord.findMany({ where: { billNo: { in: bills } }, select: { vehicleId: true, billNo: true } })).map(
        (f) => `${f.vehicleId}:${f.billNo}`,
      ),
    );
    for (const { row, v } of rows) {
      const errors: string[] = [];
      const car = vehicles.get(v.plateNo.replace(/s+/g, ""));
      if (!v.plateNo) errors.push("ไม่มีทะเบียนรถ");
      else if (!car) errors.push(`ไม่พบรถทะเบียน ${v.plateNo}`);
      const day = dateOr(v.filledAt, errors, "วันที่เติม");
      if (!v.filledAt) errors.push("ไม่มีวันที่เติม");
      const liters = numOr(v.liters, errors, "จำนวนลิตร");
      const amount = numOr(v.amount, errors, "จำนวนเงิน");
      const mileage = numOr(v.mileage, errors, "เลขไมล์", { int: true });
      if (v.liters && liters === 0) errors.push("จำนวนลิตรต้องมากกว่า 0");
      if (!v.liters) errors.push("ไม่มีจำนวนลิตร");
      if (!v.amount) errors.push("ไม่มีจำนวนเงิน");
      // Fuel is bought during the day: keep the date at noon Thai time so it never slips to the previous day.
      const filledAt = day ? new Date(day.getTime() + 5 * 3_600_000) : null;
      if (filledAt && filledAt > new Date()) errors.push("วันที่เติมเป็นวันในอนาคต");
      if (filledAt && closed && day! <= closed) errors.push("วันที่เติมอยู่ในเดือนที่ปิดงวดแล้ว");
      const key = car && v.billNo ? `${car.id}:${v.billNo}` : "";
      if (key && seen.has(key)) errors.push(`บิล ${v.billNo} ซ้ำในไฟล์`);
      if (key) seen.add(key);
      const label = `${v.plateNo || "-"}${v.billNo ? ` · บิล ${v.billNo}` : ""}`;
      if (errors.length) {
        out.push({ row, action: "error", label, errors, changes: [] });
        continue;
      }
      if (key && existing.has(key)) {
        out.push({ row, action: "same", label, errors, changes: ["มีบิลนี้อยู่แล้ว (ข้าม)"] });
        continue;
      }
      out.push({
        row,
        action: "create",
        label,
        errors,
        changes: [`${show(day)} · ${liters} ลิตร · ${amount} บาท`],
        apply: async (tx, actor) => {
          const f = await tx.fuelRecord.create({
            data: {
              vehicleId: car!.id,
              filledAt: filledAt!,
              billNo: v.billNo || null,
              liters: qty(liters!),
              amount: money(amount!),
              station: v.station || null,
              mileage: mileage,
              note: v.note || null,
              createdById: actor.id,
            },
          });
          await writeAudit(tx, actor, {
            action: "CREATE",
            module: "fuel",
            refId: f.id,
            refDocNo: v.billNo || v.plateNo,
            note: "นำเข้าจาก Excel",
            newValue: f,
          });
        },
      });
    }
    return out;
  }

  // vehicles
  const plates = rows.map((r) => r.v.plateNo).filter(Boolean);
  const existing = new Map(
    (await db.vehicle.findMany({ where: { plateNo: { in: plates } } })).map(
      (x) => [x.plateNo, x],
    ),
  );
  for (const { row, v } of rows) {
    const errors: string[] = [];
    if (!v.plateNo) errors.push("ไม่มีทะเบียนรถ");
    if (v.plateNo && seen.has(v.plateNo))
      errors.push(`ทะเบียน ${v.plateNo} ซ้ำในไฟล์`);
    if (v.plateNo) seen.add(v.plateNo);
    const ex = existing.get(v.plateNo);
    const year = numOr(v.year, errors, "ปีรถ", { int: true, min: 1950 });
    const departmentId = ref(lk, "department", v.department, errors);
    const taxDueAt = dateOr(v.taxDueAt, errors, "ภาษีหมดอายุ");
    const actDueAt = dateOr(v.actDueAt, errors, "พ.ร.บ. หมดอายุ");
    const insuranceDueAt = dateOr(v.insuranceDueAt, errors, "ประกันหมดอายุ");
    const serviceEveryKm = numOr(v.serviceEveryKm, errors, "เช็กระยะทุก", {
      int: true,
    });
    const nextServiceKm = numOr(v.nextServiceKm, errors, "เช็กระยะครั้งถัดไป", {
      int: true,
    });
    const label = v.plateNo || "(ไม่มีทะเบียน)";
    if (errors.length) {
      out.push({ row, action: "error", label, errors, changes: [] });
      continue;
    }
    const fields: Record<string, unknown> = Object.fromEntries(
      Object.entries({
        province: v.province,
        brand: v.brand,
        model: v.model,
        vehicleType: v.vehicleType,
        fuelType: v.fuelType,
        color: v.color,
        year,
        departmentId,
        taxDueAt,
        actDueAt,
        insuranceDueAt,
        insurer: v.insurer,
        serviceEveryKm,
        nextServiceKm,
      }).filter(([, val]) => val !== "" && val != null),
    );
    if (ex) {
      const patch = Object.fromEntries(
        Object.entries(fields).filter(
          ([k, val]) =>
            cmpKey((ex as Record<string, unknown>)[k]) !== cmpKey(val),
        ),
      );
      const changes = Object.keys(patch).map(
        (k) =>
          `${FIELD[k] ?? k}: ${show((ex as Record<string, unknown>)[k])} → ${show(patch[k])}`,
      );
      out.push({
        row,
        action: changes.length ? "update" : "same",
        label,
        errors,
        changes,
        apply: changes.length
          ? async (tx, actor) => {
              await tx.vehicle.update({
                where: { id: ex.id },
                data: { ...patch, updatedById: actor.id },
              });
              await writeAudit(tx, actor, {
                action: "UPDATE",
                module: "vehicle",
                refId: ex.id,
                refDocNo: ex.plateNo,
                note: "นำเข้าจาก Excel",
                newValue: patch,
              });
            }
          : undefined,
      });
    } else {
      out.push({
        row,
        action: "create",
        label,
        errors,
        changes: [
          [v.brand, v.model, v.vehicleType].filter(Boolean).join(" ") ||
            "รถใหม่",
        ],
        apply: async (tx, actor) => {
          const x = await tx.vehicle.create({
            data: {
              ...(fields as object),
              plateNo: v.plateNo,
              createdById: actor.id,
              updatedById: actor.id,
            },
          });
          await writeAudit(tx, actor, {
            action: "CREATE",
            module: "vehicle",
            refId: x.id,
            refDocNo: x.plateNo,
            note: "นำเข้าจาก Excel",
            newValue: x,
          });
        },
      });
    }
  }
  return out;
}

const summary = (rows: PlanRow[]) => ({
  create: rows.filter((r) => r.action === "create").length,
  update: rows.filter((r) => r.action === "update").length,
  same: rows.filter((r) => r.action === "same").length,
  error: rows.filter((r) => r.action === "error").length,
});

/** What the file would do, row by row. Nothing is saved. */
export async function previewImport(
  actor: Actor,
  kind: ImportKind,
  file: Buffer,
) {
  assertCan(actor, IMPORT_KINDS[kind].permission);
  const rows = await plan(prisma, kind, sheetRows(kind, file));
  const clean = rows.map(({ apply: _a, ...r }) => r);
  return { rows: clean, summary: summary(clean) };
}

/** Save the file: re-checked inside one transaction; refused if any row has an error. */
export async function applyImport(
  actor: Actor,
  kind: ImportKind,
  file: Buffer,
) {
  assertCan(actor, IMPORT_KINDS[kind].permission);
  const parsed = sheetRows(kind, file);
  return prisma.$transaction(
    async (tx) => {
      const rows = await plan(tx, kind, parsed);
      const bad = rows.filter((r) => r.action === "error");
      if (bad.length)
        throw invalid(
          `มีข้อผิดพลาด ${bad.length} แถว แก้ไขในไฟล์แล้วอัปโหลดใหม่`,
          bad.slice(0, 20).map((r) => `แถว ${r.row}: ${r.errors.join(", ")}`),
        );
      for (const r of rows) await r.apply?.(tx, actor);
      return summary(rows); // each created/updated record has its own audit entry ("นำเข้าจาก Excel")
    },
    { timeout: 120_000, maxWait: 10_000 },
  );
}
