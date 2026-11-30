import { z } from "zod";
import { inTransaction, prisma, type Tx } from "@/lib/db";
import { assertCan, type Actor } from "@/lib/authz";
import { conflict, invalid, notFound } from "@/lib/errors";
import { writeAudit } from "@/lib/audit";
import { DEFAULT_PATTERN, DOC_TYPES, formatDocNo, type DocType } from "@/lib/docnumber";
import { tzParts } from "@/lib/time";

const text = (max: number) => z.preprocess((v) => (v === "" ? null : v), z.string().trim().max(max).nullable().optional());

// ───────────────────────── Company (SRS 17.1) ─────────────────────────

export const companySchema = z.object({
  name: z.string().trim().min(1, "กรุณาระบุชื่อบริษัท").max(200),
  address: text(500), // the old free-text address; kept only while no separate fields are filled
  addressNo: text(50),
  moo: text(20),
  road: text(200),
  subdistrict: text(100),
  district: text(100),
  province: text(100),
  postalCode: text(20),
  phone: text(50),
  contactName: text(200),
  contactPosition: text(200),
  email: z.preprocess((v) => (v === "" ? null : v), z.string().trim().email("อีเมลไม่ถูกต้อง").max(200).nullable().optional()),
  taxId: text(30),
  reportFooter: text(500),
  logoId: text(50),
  siteName: text(100),
  siteLogoId: text(50),
  loanDueSoonDays: z.coerce.number().int().min(0).max(30).default(2),
  allowSelfApproval: z.boolean().default(false),
});

type AddressParts = Partial<Record<"addressNo" | "moo" | "road" | "subdistrict" | "district" | "province" | "postalCode", string | null>>;

/** Thai address on one line: "เลขที่ 10 หมู่ 10 ถนน … ตำบล… อำเภอ… จังหวัด… 18110". */
export function formatAddress(a: AddressParts) {
  const bkk = /กรุงเทพ/.test(a.province ?? "");
  const parts = [
    a.addressNo && `เลขที่ ${a.addressNo}`,
    a.moo && `หมู่ ${a.moo}`,
    a.road && `ถนน${a.road}`,
    a.subdistrict && `${bkk ? "แขวง" : "ตำบล"}${a.subdistrict}`,
    a.district && `${bkk ? "เขต" : "อำเภอ"}${a.district}`,
    a.province && (bkk ? a.province : `จังหวัด${a.province}`),
    a.postalCode,
  ];
  return parts.filter(Boolean).join(" ") || null;
}

/** The company's contact lines for a printed letterhead: street, then province + postcode, then phone/email, then contact person. */
export function companyHeaderLines(c: AddressParts & { address?: string | null; phone?: string | null; email?: string | null; taxId?: string | null; contactName?: string | null; contactPosition?: string | null }) {
  const street = formatAddress({ addressNo: c.addressNo, moo: c.moo, road: c.road, subdistrict: c.subdistrict, district: c.district });
  const area = formatAddress({ province: c.province, postalCode: c.postalCode });
  const lines = street || area ? [street, area] : [c.address];
  lines.push(
    [c.phone && `โทรศัพท์ ${c.phone}`, c.email && `อีเมล ${c.email}`].filter(Boolean).join("  ·  "),
    c.taxId ? `เลขประจำตัวผู้เสียภาษี ${c.taxId}` : null,
    [c.contactName && `ผู้ติดต่อ ${c.contactName}`, c.contactPosition && `ตำแหน่ง ${c.contactPosition}`].filter(Boolean).join("  "),
  );
  return lines.filter((l): l is string => !!l);
}

export async function updateCompany(actor: Actor, input: z.input<typeof companySchema>) {
  assertCan(actor, "settings:manage");
  const parsed = companySchema.parse(input);
  const data = { ...parsed, address: formatAddress(parsed) ?? parsed.address ?? null };
  return inTransaction(async (tx) => {
    const before = await tx.companySetting.findUnique({ where: { id: 1 } });
    if (data.logoId && !(await tx.attachment.findFirst({ where: { id: data.logoId, module: "company" } }))) throw invalid("ไม่พบไฟล์โลโก้");
    if (data.siteLogoId && !(await tx.attachment.findFirst({ where: { id: data.siteLogoId, module: "company", kind: "site_logo" } }))) throw invalid("ไม่พบไฟล์โลโก้เว็บไซต์");
    const after = await tx.companySetting.upsert({ where: { id: 1 }, update: { ...data, updatedById: actor.id }, create: { id: 1, ...data, updatedById: actor.id } });
    await writeAudit(tx, actor, { action: "UPDATE", module: "settings", refDocNo: "company", oldValue: before, newValue: after });
    return after;
  });
}

// ───────────────────────── Master data (SRS 17.2) ─────────────────────────

export const MASTER_TYPES = {
  departments: { label: "แผนก", hasActive: true },
  locations: { label: "สถานที่จัดเก็บ", hasActive: true },
  "equipment-categories": { label: "ประเภทอุปกรณ์", hasActive: true },
  "material-categories": { label: "ประเภทวัสดุ", hasActive: true },
  units: { label: "หน่วยนับ", hasActive: false },
  suppliers: { label: "ผู้จำหน่าย", hasActive: true },
} as const;
export type MasterType = keyof typeof MASTER_TYPES;

export const masterSchema = z.object({
  code: z
    .string()
    .trim()
    .min(1, "กรุณาระบุรหัส")
    .max(30)
    .regex(/^[A-Za-z0-9._-]+$/, "รหัสใช้ได้เฉพาะ A-Z, 0-9, . _ -"),
  name: z.string().trim().min(1, "กรุณาระบุชื่อ").max(200),
  isActive: z.boolean().default(true),
  // Supplier-only fields; ignored for other types.
  taxId: text(30),
  contactName: text(200),
  phone: text(50),
  email: z.preprocess((v) => (v === "" ? null : v), z.string().trim().email("อีเมลไม่ถูกต้อง").max(200).nullable().optional()),
  address: text(500),
});

type MasterRow = { id: string; code: string; name: string; isActive?: boolean } & Record<string, unknown>;
interface Delegate {
  findMany(args: object): Promise<MasterRow[]>;
  findUnique(args: object): Promise<MasterRow | null>;
  create(args: object): Promise<MasterRow>;
  update(args: object): Promise<MasterRow>;
}

/** Same CRUD for every master table; the delegate cast is safe because all share code/name(/isActive). */
function delegate(tx: Tx | typeof prisma, type: MasterType): Delegate {
  const map = {
    departments: tx.department,
    locations: tx.location,
    "equipment-categories": tx.equipmentCategory,
    "material-categories": tx.materialCategory,
    units: tx.unit,
    suppliers: tx.supplier,
  } as const;
  return map[type] as unknown as Delegate;
}

function pick(type: MasterType, d: z.infer<typeof masterSchema>) {
  const base = { code: d.code, name: d.name, ...(MASTER_TYPES[type].hasActive ? { isActive: d.isActive } : {}) };
  return type === "suppliers" ? { ...base, taxId: d.taxId ?? null, contactName: d.contactName ?? null, phone: d.phone ?? null, email: d.email ?? null, address: d.address ?? null } : base;
}

export function isMasterType(t: string): t is MasterType {
  return Object.hasOwn(MASTER_TYPES, t);
}

export async function listMaster(type: MasterType) {
  return delegate(prisma, type).findMany({ orderBy: [{ code: "asc" }] });
}

export async function createMaster(actor: Actor, type: MasterType, input: z.input<typeof masterSchema>) {
  assertCan(actor, "settings:manage");
  const data = pick(type, masterSchema.parse(input));
  return inTransaction(async (tx) => {
    const row = await delegate(tx, type).create({ data });
    await writeAudit(tx, actor, { action: "CREATE", module: "master_data", refId: row.id, refDocNo: `${type}:${row.code}`, newValue: row });
    return row;
  });
}

/** Rows are never deleted (they are referenced by history); deactivating hides them from new entries. */
export async function updateMaster(actor: Actor, type: MasterType, id: string, input: z.input<typeof masterSchema>) {
  assertCan(actor, "settings:manage");
  const data = pick(type, masterSchema.parse(input));
  return inTransaction(async (tx) => {
    const d = delegate(tx, type);
    const before = await d.findUnique({ where: { id } });
    if (!before) throw notFound(MASTER_TYPES[type].label);
    const after = await d.update({ where: { id }, data });
    const changed = Object.keys(data).filter((k) => before[k] !== after[k]);
    if (changed.length) {
      await writeAudit(tx, actor, {
        action: "UPDATE",
        module: "master_data",
        refId: id,
        refDocNo: `${type}:${after.code}`,
        oldValue: Object.fromEntries(changed.map((k) => [k, before[k]])),
        newValue: Object.fromEntries(changed.map((k) => [k, after[k]])),
      });
    }
    return after;
  });
}

// ───────────────────────── Document numbers (SRS 17.3) ─────────────────────────

export const DOC_TYPE_LABEL: Record<DocType, string> = {
  EQ: "รหัสอุปกรณ์",
  MAT: "รหัสวัสดุ",
  REQ: "ใบเบิกวัสดุ",
  BOR: "ใบยืมอุปกรณ์",
  RET: "ใบคืนวัสดุ",
  PO: "ใบสั่งซื้อ",
  GR: "ใบรับสินค้า",
  REP: "ใบแจ้งซ่อม",
  STK: "ใบตรวจนับ",
  STX: "ธุรกรรมสต็อก",
  VT: "ใบเบิกรถ",
  JOB: "งาน (รวมหลายใบเบิก)",
};

/** Where each document number lives, to refuse a format whose next number already exists. */
const DOC_TABLE: Record<DocType, [string, string]> = {
  EQ: ["equipment", "code"],
  MAT: ["materials", "code"],
  REQ: ["requisitions", "doc_no"],
  BOR: ["loans", "doc_no"],
  RET: ["returns", "doc_no"],
  PO: ["purchase_orders", "doc_no"],
  GR: ["goods_receipts", "doc_no"],
  REP: ["maintenance_orders", "doc_no"],
  STK: ["stocktake_sessions", "doc_no"],
  STX: ["stock_transactions", "tx_no"],
  VT: ["vehicle_trips", "doc_no"],
  JOB: ["jobs", "doc_no"],
};

export const docFormatSchema = z.object({
  prefix: z
    .string()
    .trim()
    .min(1, "กรุณาระบุคำนำหน้า")
    .max(10)
    .regex(/^[A-Za-z0-9-]+$/, "คำนำหน้าใช้ได้เฉพาะ A-Z, 0-9 และ -"),
  pattern: z
    .string()
    .trim()
    .max(60)
    .refine((p) => /\{SEQ(:[1-8])?\}/.test(p), "รูปแบบต้องมี {SEQ} หรือ {SEQ:n} (n = 1–8)")
    .refine((p) => p.replace(/\{(PREFIX|YYYY|YY|MM|SEQ(:[1-8])?)\}/g, "").match(/^[A-Za-z0-9/_.-]*$/) !== null, "ใช้ได้เฉพาะ {PREFIX} {YYYY} {YY} {MM} {SEQ:n} และตัวคั่น - / _ ."),
});

async function numberExists(db: Tx | typeof prisma, t: DocType, value: string) {
  const [table, column] = DOC_TABLE[t];
  const rows = await db.$queryRawUnsafe<{ n: number }[]>(`SELECT 1 AS n FROM "${table}" WHERE "${column}" = $1 LIMIT 1`, value);
  return rows.length > 0;
}

export async function listDocFormats(now = new Date()) {
  const { year, month } = tzParts(now);
  const rows = await prisma.documentSequence.findMany({ orderBy: [{ docType: "asc" }, { year: "desc" }] });
  return Promise.all(
    (Object.keys(DOC_TYPES) as DocType[]).map(async (t) => {
      const current = rows.find((r) => r.docType === t && r.year === year);
      const latest = current ?? rows.find((r) => r.docType === t);
      const prefix = latest?.prefix ?? DOC_TYPES[t];
      const pattern = latest?.pattern ?? DEFAULT_PATTERN;
      const last = current?.lastNumber ?? 0;
      // Codes typed by hand (equipment, materials) are skipped when issuing (nextFreeCode), so preview the same way.
      let seq = last + 1;
      while (seq < last + 200 && (await numberExists(prisma, t, formatDocNo(pattern, prefix, year, month, seq)))) seq++;
      return { docType: t, label: DOC_TYPE_LABEL[t], prefix, pattern, lastNumber: last, next: formatDocNo(pattern, prefix, year, month, seq) };
    }),
  );
}

/**
 * Change a document type's prefix/pattern from now on (this year's counter continues). Refused when the
 * next number it would produce already exists — the DB unique constraint is the final guard.
 */
export async function updateDocFormat(actor: Actor, docType: string, input: z.input<typeof docFormatSchema>) {
  assertCan(actor, "settings:manage");
  if (!Object.hasOwn(DOC_TYPES, docType)) throw notFound("ประเภทเอกสาร");
  const t = docType as DocType;
  const data = docFormatSchema.parse(input);
  const { year, month } = tzParts(new Date());
  return inTransaction(async (tx) => {
    const current = await tx.documentSequence.findUnique({ where: { docType_year: { docType: t, year } } });
    const next = formatDocNo(data.pattern, data.prefix, year, month, (current?.lastNumber ?? 0) + 1);
    // Equipment/material codes skip taken numbers anyway; for documents a clash would block every new document.
    if (t !== "EQ" && t !== "MAT" && (await numberExists(tx, t, next))) throw conflict("DOC_NUMBER_CLASH", `เลขถัดไป ${next} มีอยู่แล้วในระบบ กรุณาใช้รูปแบบอื่น`);
    const row = await tx.documentSequence.upsert({
      where: { docType_year: { docType: t, year } },
      update: { prefix: data.prefix, pattern: data.pattern },
      create: { docType: t, year, prefix: data.prefix, pattern: data.pattern, lastNumber: 0 },
    });
    await writeAudit(tx, actor, {
      action: "UPDATE",
      module: "settings",
      refDocNo: `doc:${t}`,
      oldValue: current ? { prefix: current.prefix, pattern: current.pattern } : null,
      newValue: { prefix: row.prefix, pattern: row.pattern, next },
    });
    return { next };
  });
}
