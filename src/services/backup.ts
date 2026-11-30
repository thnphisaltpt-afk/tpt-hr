import { createHash } from "node:crypto";
import { existsSync } from "node:fs";
import {
  access,
  copyFile,
  mkdir,
  readdir,
  readFile,
  stat,
  unlink,
  writeFile,
} from "node:fs/promises";
import { constants as FS } from "node:fs";
import { z } from "zod";
import path from "node:path";
import { gunzipSync, gzipSync } from "node:zlib";
import { Prisma } from "@prisma/client";
import { writeAudit } from "@/lib/audit";
import { assertCan, type Actor } from "@/lib/authz";
import { prisma } from "@/lib/db";
import { AppError, invalid, notFound } from "@/lib/errors";
import { uploadRoot } from "@/lib/storage";
import { COMPANY_TZ } from "@/lib/time";
import { PERMISSIONS } from "@/lib/permissions";

/**
 * Backup and restore (SRS 17.4, Test 14).
 *
 * A backup is one gzip'd JSON file on the server holding every business table (a consistent
 * REPEATABLE READ snapshot) plus the uploaded files, with a SHA-256 checksum. Restore is two-step:
 * validate (format, checksum, columns, every reference between rows, ledger arithmetic) → replace all
 * data in one transaction, after automatically backing up what is there now. Sessions are cleared, so
 * everyone signs in again against the restored users.
 *
 * Not in a backup: sessions, idempotency keys and the backup history itself (backup_jobs survives restores).
 */

export const BACKUP_FORMAT = "equipmanage-backup";
export const BACKUP_FORMAT_VERSION = 1;
const EXCLUDED = new Set([
  "sessions",
  "idempotency_keys",
  "backup_jobs",
  "_prisma_migrations",
]);
const FILE_RE = /^[a-z0-9][a-z0-9._-]*\.json\.gz$/i;
const MAX_BACKUP_BYTES = 500 * 1024 * 1024;

export const backupDir = () =>
  path.resolve(process.env.BACKUP_DIR ?? "./backups");
const keepCount = () => Math.max(1, Number(process.env.BACKUP_KEEP) || 30);

type Row = Record<string, unknown>;
interface TableDump {
  columns: { name: string; type: string }[];
  rows: Row[];
}
export interface BackupFile {
  format: string;
  formatVersion: number;
  createdAt: string;
  createdBy: string;
  counts: Record<string, number>;
  checksum: string;
  tables: Record<string, TableDump>;
  /** storage_key → base64 file content */
  files: Record<string, string>;
}

/* ------------------------------------------------------------------ schema introspection */

async function currentTables(
  db: Prisma.TransactionClient | typeof prisma = prisma,
) {
  const cols = await db.$queryRaw<
    {
      t: string;
      c: string;
      ty: string;
      nullable: boolean;
      hasDefault: boolean;
    }[]
  >`
    SELECT table_name t, column_name c, CASE WHEN data_type = 'USER-DEFINED' THEN udt_name ELSE data_type END ty,
           is_nullable = 'YES' nullable, column_default IS NOT NULL "hasDefault"
    FROM information_schema.columns
    WHERE table_schema = current_schema() AND table_name IN (SELECT tablename FROM pg_tables WHERE schemaname = current_schema())
    ORDER BY table_name, ordinal_position`;
  const tables = new Map<
    string,
    { name: string; type: string; nullable: boolean; hasDefault: boolean }[]
  >();
  for (const c of cols) {
    if (EXCLUDED.has(c.t)) continue;
    tables.set(c.t, [
      ...(tables.get(c.t) ?? []),
      { name: c.c, type: c.ty, nullable: c.nullable, hasDefault: c.hasDefault },
    ]);
  }
  return tables;
}

async function primaryKeys(
  db: Prisma.TransactionClient | typeof prisma = prisma,
) {
  const rows = await db.$queryRaw<{ t: string; c: string }[]>`
    SELECT k.table_name t, k.column_name c FROM information_schema.key_column_usage k
    JOIN information_schema.table_constraints tc ON tc.constraint_name = k.constraint_name AND tc.table_schema = k.table_schema
    WHERE tc.constraint_type = 'PRIMARY KEY' AND k.table_schema = current_schema() ORDER BY k.table_name, k.ordinal_position`;
  const pk = new Map<string, string[]>();
  for (const r of rows) pk.set(r.t, [...(pk.get(r.t) ?? []), r.c]);
  return pk;
}

/** Foreign keys declared in the database (single-column ones; that is all the schema has). */
async function dbForeignKeys(
  db: Prisma.TransactionClient | typeof prisma = prisma,
) {
  return db.$queryRaw<{ child: string; col: string; parent: string }[]>`
    SELECT c.conrelid::regclass::text child, a.attname col, c.confrelid::regclass::text parent
    FROM pg_constraint c JOIN pg_attribute a ON a.attrelid = c.conrelid AND a.attnum = c.conkey[1]
    WHERE c.contype = 'f' AND c.connamespace = current_schema()::regnamespace`;
}

/**
 * References the application relies on that are not database foreign keys (user ids, attachments,
 * ledger links…). Checked on restore exactly like real foreign keys. Polymorphic ref_id columns are skipped.
 */
const USER_COLUMNS = [
  "created_by_id",
  "updated_by_id",
  "actor_id",
  "approver_id",
  "approved_by_id",
  "borrower_id",
  "issuer_id",
  "receiver_id",
  "reporter_id",
  "technician_id",
  "requester_id",
  "returner_id",
  "inspector_id",
  "counter_id",
  "reviewer_id",
  "custodian_id",
  "recipient_id",
  "last_issuer_id",
  "prepared_by_id",
  "performed_by_id",
];
const LOGICAL_REFS: Record<string, string> = {
  ...Object.fromEntries(USER_COLUMNS.map((c) => [c, "users"])),
  department_id: "departments",
  location_id: "locations",
  supplier_id: "suppliers",
  main_supplier_id: "suppliers",
  logo_id: "attachments",
  image_id: "attachments",
  attachment_id: "attachments",
  return_attachment_id: "attachments",
  stock_tx_id: "stock_transactions",
  adjustment_tx_id: "stock_transactions",
  source_loan_item_id: "loan_items",
  purchase_order_item_id: "purchase_order_items",
  requisition_item_id: "requisition_items",
};
/** Columns whose ids may point at a row that was legitimately never kept (audit trail of deleted users etc.). */
const SOFT_REFS = new Set(["audit_logs.actor_id"]);

async function referenceList(
  db: Prisma.TransactionClient | typeof prisma = prisma,
) {
  const tables = await currentTables(db);
  const refs = new Map<
    string,
    { table: string; column: string; parent: string; declared: boolean }
  >();
  for (const fk of await dbForeignKeys(db)) {
    if (tables.has(fk.child) && tables.has(fk.parent))
      refs.set(`${fk.child}.${fk.col}`, {
        table: fk.child,
        column: fk.col,
        parent: fk.parent,
        declared: true,
      });
  }
  for (const [t, cols] of tables) {
    for (const c of cols) {
      const parent = LOGICAL_REFS[c.name];
      const key = `${t}.${c.name}`;
      if (parent && tables.has(parent) && !refs.has(key) && !SOFT_REFS.has(key))
        refs.set(key, { table: t, column: c.name, parent, declared: false });
    }
  }
  return [...refs.values()];
}

/** Parents before children (declared FKs only); a self-reference is handled by row order. */
async function insertOrder(
  names: string[],
  db: Prisma.TransactionClient | typeof prisma = prisma,
) {
  const fks = (await dbForeignKeys(db)).filter((f) => f.child !== f.parent);
  const deps = new Map(
    names.map((n) => [
      n,
      new Set(
        fks
          .filter((f) => f.child === n && names.includes(f.parent))
          .map((f) => f.parent),
      ),
    ]),
  );
  const order: string[] = [];
  while (deps.size) {
    const ready = [...deps]
      .filter(([, d]) => [...d].every((p) => order.includes(p)))
      .map(([n]) => n);
    if (ready.length === 0)
      throw new Error(`cyclic foreign keys: ${[...deps.keys()].join(", ")}`);
    for (const n of ready.sort()) {
      order.push(n);
      deps.delete(n);
    }
  }
  return order;
}

/* ------------------------------------------------------------------ create */

const checksumOf = (b: Pick<BackupFile, "tables" | "files">) =>
  createHash("sha256")
    .update(JSON.stringify(b.tables))
    .update(JSON.stringify(b.files))
    .digest("hex");

/** Read every business table in one consistent snapshot, plus the files attachments point at. */
async function snapshot(
  createdBy: string,
): Promise<{ data: BackupFile; missingFiles: string[] }> {
  const tables: Record<string, TableDump> = {};
  await prisma.$transaction(
    async (tx) => {
      const pks = await primaryKeys(tx);
      for (const [name, cols] of await currentTables(tx)) {
        const orderBy = (pks.get(name) ?? [cols[0].name])
          .map((c) => `t."${c}"`)
          .join(", ");
        const [{ json }] = await tx.$queryRawUnsafe<{ json: string }[]>(
          `SELECT coalesce(json_agg(t ORDER BY ${orderBy}), '[]')::text json FROM "${name}" t`,
        );
        tables[name] = {
          columns: cols.map((c) => ({ name: c.name, type: c.type })),
          rows: JSON.parse(json) as Row[],
        };
      }
    },
    {
      isolationLevel: Prisma.TransactionIsolationLevel.RepeatableRead,
      timeout: 120_000,
      maxWait: 10_000,
    },
  );
  const files: Record<string, string> = {};
  const missingFiles: string[] = [];
  for (const a of tables.attachments?.rows ?? []) {
    const key = String(a.storage_key);
    try {
      files[key] = (await readFile(path.join(uploadRoot(), key))).toString(
        "base64",
      );
    } catch {
      missingFiles.push(key);
    }
  }
  const counts = Object.fromEntries(
    Object.entries(tables).map(([n, t]) => [n, t.rows.length]),
  );
  const data: BackupFile = {
    format: BACKUP_FORMAT,
    formatVersion: BACKUP_FORMAT_VERSION,
    createdAt: new Date().toISOString(),
    createdBy,
    counts,
    checksum: "",
    tables,
    files,
  };
  data.checksum = checksumOf(data);
  return { data, missingFiles };
}

/** 20261028-132400 in the company timezone, so file names match the clock users see. */
const stamp = (d = new Date()) =>
  new Intl.DateTimeFormat("sv-SE", {
    timeZone: COMPANY_TZ,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
    hour12: false,
  })
    .format(d)
    .replace(/[-:]/g, "")
    .replace(" ", "-");

async function writeBackupFile(prefix: string, data: BackupFile) {
  await mkdir(backupDir(), { recursive: true });
  let fileName = `${prefix}-${stamp()}.json.gz`;
  for (let i = 2; existsSync(path.join(backupDir(), fileName)); i++)
    fileName = `${prefix}-${stamp()}-${i}.json.gz`;
  const bytes = gzipSync(Buffer.from(JSON.stringify(data), "utf8"));
  await writeFile(path.join(backupDir(), fileName), bytes);
  return { fileName, sizeBytes: bytes.length };
}

/** Keep the newest N regular backups; uploaded and pre-restore files are left alone. */
async function prune() {
  const regular = (await listBackupFiles()).filter((f) =>
    f.fileName.startsWith("backup-"),
  );
  for (const f of regular.slice(keepCount()))
    await unlink(path.join(backupDir(), f.fileName)).catch(() => {});
}

type JobActor = Pick<Actor, "id" | "fullName" | "ip" | "userAgent">;
/** Used by the CLI (scripts/backup.ts) — scheduled backups have no signed-in user. */
export const SYSTEM_ACTOR: JobActor = {
  id: "system",
  fullName: "ระบบ (สำรองอัตโนมัติ)",
  ip: null,
  userAgent: null,
};

export async function createBackup(
  actor: Actor | JobActor,
  opts: { prefix?: "backup" | "pre-restore"; skipPermission?: boolean } = {},
) {
  if (!opts.skipPermission) assertCan(actor as Actor, "backup:manage");
  const job = await prisma.backupJob.create({
    data: { kind: "BACKUP", status: "RUNNING", actorId: actor.id },
  });
  try {
    const { data, missingFiles } = await snapshot(actor.fullName);
    const { fileName, sizeBytes } = await writeBackupFile(
      opts.prefix ?? "backup",
      data,
    );
    const detail = {
      sizeBytes,
      counts: data.counts,
      files: Object.keys(data.files).length,
      missingFiles,
      checksum: data.checksum,
    };
    await prisma.$transaction(async (tx) => {
      await tx.backupJob.update({
        where: { id: job.id },
        data: { status: "SUCCEEDED", fileName, detail, finishedAt: new Date() },
      });
      await writeAudit(tx, actor, {
        action: "BACKUP",
        module: "backup",
        refId: job.id,
        refDocNo: fileName,
        newValue: {
          sizeBytes,
          files: detail.files,
          missingFiles: missingFiles.length,
        },
      });
    });
    if ((opts.prefix ?? "backup") === "backup") await prune();
    const copy = await copyOffDisk(fileName);
    if (copy)
      await prisma.backupJob.update({
        where: { id: job.id },
        data: { detail: { ...detail, ...copy } },
      });
    return { jobId: job.id, fileName, ...detail, ...copy };
  } catch (e) {
    await prisma.backupJob.update({
      where: { id: job.id },
      data: {
        status: "FAILED",
        detail: { error: String(e) },
        finishedAt: new Date(),
      },
    });
    throw e;
  }
}

/* ------------------------------------------------------------------ files on the server */

export function safeBackupPath(fileName: string) {
  if (!FILE_RE.test(fileName) || fileName.includes(".."))
    throw invalid("ชื่อไฟล์สำรองไม่ถูกต้อง");
  return path.join(backupDir(), fileName);
}

export async function listBackupFiles() {
  const dir = backupDir();
  if (!existsSync(dir)) return [];
  const names = (await readdir(dir)).filter((n) => FILE_RE.test(n));
  const files = await Promise.all(
    names.map(async (fileName) => ({
      fileName,
      ...(({ size, mtime }) => ({ sizeBytes: size, modifiedAt: mtime }))(
        await stat(path.join(dir, fileName)),
      ),
    })),
  );
  return files.sort((a, b) => b.modifiedAt.getTime() - a.modifiedAt.getTime());
}

export async function readBackupBytes(actor: Actor, fileName: string) {
  assertCan(actor, "backup:manage");
  const full = safeBackupPath(fileName);
  if (!existsSync(full)) throw notFound("ไฟล์สำรอง");
  const bytes = await readFile(full);
  await prisma.$transaction((tx) =>
    writeAudit(tx, actor, {
      action: "EXPORT",
      module: "backup",
      refDocNo: fileName,
      note: "ดาวน์โหลดไฟล์สำรองข้อมูล",
    }),
  );
  return bytes;
}

/** Store an uploaded backup next to the server's own backups so it can be validated and restored by name. */
export async function saveUploadedBackup(
  actor: Actor,
  originalName: string,
  bytes: Buffer,
) {
  assertCan(actor, "backup:manage");
  if (bytes.length === 0) throw invalid("ไฟล์ว่างเปล่า");
  if (bytes.length > MAX_BACKUP_BYTES) throw invalid("ไฟล์มีขนาดเกิน 500 MB");
  if (bytes[0] !== 0x1f || bytes[1] !== 0x8b)
    throw invalid("ไม่ใช่ไฟล์สำรองของระบบ (ต้องเป็นไฟล์ .json.gz ที่สร้างจากหน้านี้)");
  await mkdir(backupDir(), { recursive: true });
  const base =
    originalName
      .replace(/\.json\.gz$/i, "")
      .replace(/[^a-z0-9._-]+/gi, "-")
      .replace(/^[-.]+/, "")
      .slice(0, 60) || "file";
  const fileName = `uploaded-${stamp()}-${base}.json.gz`;
  await writeFile(path.join(backupDir(), fileName), bytes);
  const job = await prisma.backupJob.create({
    data: {
      kind: "IMPORT",
      status: "SUCCEEDED",
      fileName,
      actorId: actor.id,
      detail: { originalName, sizeBytes: bytes.length },
      finishedAt: new Date(),
    },
  });
  return { fileName, jobId: job.id };
}

/* ------------------------------------------------------------------ validate */

export interface ValidationReport {
  ok: boolean;
  fileName: string;
  createdAt: string | null;
  createdBy: string | null;
  counts: Record<string, number>;
  files: number;
  errors: string[];
  warnings: string[];
}

const D = (v: unknown) => new Prisma.Decimal(String(v ?? 0));
const MAX_LISTED = 5;

function parseBackup(bytes: Buffer): { data?: BackupFile; error?: string } {
  let text: string;
  try {
    text = gunzipSync(bytes).toString("utf8");
  } catch {
    return { error: "ไฟล์เสียหายหรือไม่ใช่ไฟล์ gzip" };
  }
  try {
    const data = JSON.parse(text) as BackupFile;
    if (data?.format !== BACKUP_FORMAT)
      return { error: "ไม่ใช่ไฟล์สำรองของ EquipManage" };
    if (data.formatVersion !== BACKUP_FORMAT_VERSION)
      return {
        error: `รูปแบบไฟล์รุ่น ${data.formatVersion} ไม่รองรับ (รองรับรุ่น ${BACKUP_FORMAT_VERSION})`,
      };
    if (
      typeof data.tables !== "object" ||
      typeof data.files !== "object" ||
      typeof data.checksum !== "string"
    )
      return { error: "โครงสร้างไฟล์ไม่ครบ" };
    return { data };
  } catch {
    return { error: "อ่านข้อมูล JSON ในไฟล์ไม่ได้" };
  }
}

/**
 * Bring a backup taken by an older version up to the current columns (after its checksum was verified).
 * Each step mirrors a migration in prisma/migrations and only runs when the old shape is present.
 */
export function upgradeBackup(data: BackupFile) {
  // 0003_receipt_invoice_list: goods_receipts.supplier_invoice_no → invoice_nos[]
  const gr = data.tables.goods_receipts;
  if (
    gr &&
    gr.columns.some((c) => c.name === "supplier_invoice_no") &&
    !gr.columns.some((c) => c.name === "invoice_nos")
  ) {
    gr.columns = [
      ...gr.columns.filter((c) => c.name !== "supplier_invoice_no"),
      { name: "invoice_nos", type: "ARRAY" },
    ];
    gr.rows = gr.rows.map(({ supplier_invoice_no, ...r }) => ({
      ...r,
      invoice_nos: supplier_invoice_no ? [supplier_invoice_no] : [],
    }));
  }
  const cs = data.tables.company_settings;
  // 0006_site_branding: website name and logo.
  if (cs && !cs.columns.some((c) => c.name === "site_name")) {
    cs.columns = [
      ...cs.columns,
      { name: "site_name", type: "text" },
      { name: "site_logo_id", type: "text" },
    ];
    cs.rows = cs.rows.map((r) => ({
      ...r,
      site_name: null,
      site_logo_id: null,
    }));
  }
  // 0005_company_address: separate address fields (the old one-line address stays in "address").
  if (cs && !cs.columns.some((c) => c.name === "address_no")) {
    const added = [
      "address_no",
      "moo",
      "road",
      "subdistrict",
      "district",
      "province",
      "postal_code",
      "contact_name",
      "contact_position",
    ];
    cs.columns = [
      ...cs.columns,
      ...added.map((name) => ({ name, type: "text" })),
    ];
    cs.rows = cs.rows.map((r) => ({
      ...r,
      ...Object.fromEntries(added.map((c) => [c, null])),
    }));
  }
  // 0007_unified_requisition: requisitions.loan_id, an empty bills table, and every loan wrapped in a requisition
  // with the loan's document number — exactly what the migration does to a live database.
  const rq = data.tables.requisitions;
  if (rq && !rq.columns.some((c) => c.name === "loan_id")) {
    rq.columns = [...rq.columns, { name: "loan_id", type: "text" }];
    rq.rows = rq.rows.map((r) => ({ ...r, loan_id: null }));
    const docNos = new Set(rq.rows.map((r) => String(r.doc_no)));
    const status = (s: unknown) =>
      ["DRAFT", "PENDING_APPROVAL", "APPROVED", "CANCELLED"].includes(String(s))
        ? String(s)
        : "ISSUED";
    for (const l of data.tables.loans?.rows ?? []) {
      if (docNos.has(String(l.doc_no))) continue;
      rq.rows.push({
        id: `rq_${l.id}`,
        doc_no: l.doc_no,
        requested_at: l.created_at,
        requester_id: l.borrower_id,
        department_id: l.department_id,
        purpose: l.purpose,
        approver_id: l.approver_id,
        approved_at: l.approved_at,
        status: status(l.status),
        note: l.note,
        created_at: l.created_at,
        created_by_id: l.created_by_id,
        updated_at: l.updated_at,
        updated_by_id: l.updated_by_id,
        loan_id: l.id,
      });
    }
  }
  if (rq && !data.tables.requisition_expenses) {
    const cols = [
      "id",
      "requisition_id",
      "kind",
      "paid_at",
      "bill_no",
      "vendor",
      "description",
      "amount",
      "note",
      "created_at",
      "created_by_id",
      "updated_at",
      "updated_by_id",
    ];
    data.tables.requisition_expenses = {
      columns: cols.map((c) => ({ name: c, type: "text" })),
      rows: [],
    };
  }
  // 0008_jobs: an empty job list, and requisitions not yet filed under any job.
  if (data.tables.requisitions && !data.tables.jobs) {
    const cols = [
      "id",
      "doc_no",
      "name",
      "location",
      "customer",
      "description",
      "start_date",
      "end_date",
      "status",
      "closed_at",
      "closed_by_id",
      "created_at",
      "created_by_id",
      "updated_at",
      "updated_by_id",
    ];
    data.tables.jobs = {
      columns: cols.map((c) => ({ name: c, type: "text" })),
      rows: [],
    };
    if (!data.tables.requisitions.columns.some((c) => c.name === "job_id"))
      data.tables.requisitions.columns.push({ name: "job_id", type: "text" });
  }
  // 0004_vehicles: new empty tables, and the vehicle permissions granted the way the migration grants them.
  const VEHICLE_TABLES: Record<string, string[]> = {
    vehicles: [
      "id",
      "plate_no",
      "province",
      "brand",
      "model",
      "color",
      "vehicle_type",
      "fuel_type",
      "year",
      "department_id",
      "note",
      "is_active",
      "created_at",
      "updated_at",
      "created_by_id",
      "updated_by_id",
    ],
    vehicle_trips: [
      "id",
      "doc_no",
      "vehicle_id",
      "requester_id",
      "driver_name",
      "purpose",
      "destination",
      "depart_at",
      "expected_return_at",
      "returned_at",
      "start_mileage",
      "end_mileage",
      "advance_amount",
      "advance_used",
      "status",
      "note",
      "cancel_reason",
      "created_at",
      "updated_at",
    ],
    fuel_records: [
      "id",
      "vehicle_id",
      "trip_id",
      "filled_at",
      "bill_no",
      "liters",
      "amount",
      "station",
      "mileage",
      "note",
      "created_by_id",
      "created_at",
      "updated_at",
    ],
  };
  if (data.tables.goods_receipts && !data.tables.vehicles) {
    for (const [name, cols] of Object.entries(VEHICLE_TABLES))
      data.tables[name] = {
        columns: cols.map((c) => ({ name: c, type: "text" })),
        rows: [],
      };
    const perms = data.tables.permissions;
    const roles = data.tables.role_permissions;
    if (
      perms &&
      roles &&
      !perms.rows.some((p) => String(p.code).startsWith("vehicle:"))
    ) {
      const grants: Record<string, string[]> = {
        "vehicle:read": [
          "ADMIN",
          "MANAGER",
          "ASSET_OFFICER",
          "WAREHOUSE",
          "PURCHASING",
          "TECHNICIAN",
          "EMPLOYEE",
          "AUDITOR",
        ],
        "vehicle:use": [
          "ADMIN",
          "MANAGER",
          "ASSET_OFFICER",
          "WAREHOUSE",
          "PURCHASING",
          "TECHNICIAN",
          "EMPLOYEE",
        ],
        "vehicle:manage": ["ADMIN", "MANAGER", "ASSET_OFFICER"],
      };
      const roleId = new Map(
        (data.tables.roles?.rows ?? []).map((r) => [
          String(r.code),
          String(r.id),
        ]),
      );
      for (const [code, roleCodes] of Object.entries(grants)) {
        const id = `perm_${code.replace(":", "_")}`;
        perms.rows.push({
          id,
          code,
          module: "vehicle",
          description: PERMISSIONS[code as keyof typeof PERMISSIONS],
        });
        for (const rc of roleCodes)
          if (roleId.has(rc))
            roles.rows.push({ role_id: roleId.get(rc), permission_id: id });
      }
    }
  }
  // 0009_job_vehicle_trips: trips not yet filed under any job (after 0004 so the vehicle tables exist).
  const trips = data.tables.vehicle_trips;
  if (trips && !trips.columns.some((c) => c.name === "job_id"))
    trips.columns.push({ name: "job_id", type: "text" });
  // 0012_vehicle_depreciation: cars from older backups simply have no depreciation data yet.
  const cars = data.tables.vehicles;
  if (cars) {
    const add: [string, string][] = [
      ["purchase_price", "numeric"],
      ["in_service_at", "date"],
      ["useful_life_years", "integer"],
      ["salvage_value", "numeric"],
      ["disposed_at", "date"],
    ];
    for (const [name, type] of add)
      if (!cars.columns.some((c) => c.name === name))
        cars.columns.push({ name, type });
  }
  // 0024_pack_units: older orders used the material's base unit and had no pack definitions.
  // Both schema additions must be absent. A backup missing just one still needs validation to fail.
  const poItems = data.tables.purchase_order_items;
  if (
    Array.isArray(poItems?.columns) &&
    Array.isArray(poItems.rows) &&
    !data.tables.material_pack_units &&
    data.counts?.material_pack_units === undefined &&
    !poItems.columns.some((c) => c.name === "unit_factor")
  ) {
    data.tables.material_pack_units = {
      columns: [
        { name: "id", type: "text" },
        { name: "material_id", type: "text" },
        { name: "name", type: "text" },
        { name: "factor", type: "numeric" },
        { name: "created_at", type: "timestamp with time zone" },
      ],
      rows: [],
    };
    poItems.columns.push({ name: "unit_factor", type: "numeric" });
    poItems.rows = poItems.rows.map((row) => ({ ...row, unit_factor: 1 }));
  }
}

/** Every check runs and every problem is reported, so the admin sees the whole picture before deciding. */
export async function validateBackupData(
  data: BackupFile,
  fileName: string,
): Promise<ValidationReport> {
  const errors: string[] = [];
  const warnings: string[] = [];
  const report = (): ValidationReport => ({
    ok: errors.length === 0,
    fileName,
    createdAt: data.createdAt ?? null,
    createdBy: data.createdBy ?? null,
    counts: Object.fromEntries(
      Object.entries(data.tables).map(([n, t]) => [n, t.rows?.length ?? 0]),
    ),
    files: Object.keys(data.files).length,
    errors,
    warnings,
  });

  // 1. Integrity of the file itself.
  if (checksumOf(data) !== data.checksum) {
    errors.push("ค่าตรวจสอบ (checksum) ไม่ตรง — ไฟล์ถูกแก้ไขหรือเสียหาย");
    return report();
  }

  upgradeBackup(data);

  // 2. Same tables and columns as this version of the system.
  const current = await currentTables();
  for (const name of current.keys())
    if (!data.tables[name]) errors.push(`ไม่มีตาราง ${name} ในไฟล์สำรอง`);
  for (const name of Object.keys(data.tables))
    if (!current.has(name)) errors.push(`ตาราง ${name} ไม่มีในระบบรุ่นนี้`);
  for (const [name, cols] of current) {
    const t = data.tables[name];
    if (!t) continue;
    if (!Array.isArray(t.rows) || !Array.isArray(t.columns)) {
      errors.push(`ตาราง ${name}: โครงสร้างไม่ถูกต้อง`);
      continue;
    }
    const inFile = new Set(t.columns.map((c) => c.name));
    for (const c of cols) {
      const isPackFactor = name === "purchase_order_items" && c.name === "unit_factor";
      if (!inFile.has(c.name) && (isPackFactor || (!c.nullable && !c.hasDefault)))
        errors.push(`ตาราง ${name}: ไม่มีคอลัมน์ที่จำเป็น ${c.name}`);
      else if (!inFile.has(c.name))
        warnings.push(`ตาราง ${name}: ไม่มีคอลัมน์ ${c.name} (จะใช้ค่าว่าง/ค่าเริ่มต้น)`);
    }
    for (const c of t.columns)
      if (!cols.some((x) => x.name === c.name))
        errors.push(`ตาราง ${name}: คอลัมน์ ${c.name} ไม่มีในระบบรุ่นนี้`);
    const required = cols
      .filter((c) => !c.nullable && !c.hasDefault)
      .map((c) => c.name);
    const missing = t.rows.filter((r) =>
      required.some((c) => r[c] == null),
    ).length;
    if (missing) errors.push(`ตาราง ${name}: ${missing} แถวไม่มีค่าในคอลัมน์ที่จำเป็น`);
  }
  if (errors.length) return report();

  // 3. Unique primary keys.
  const pks = await primaryKeys();
  for (const [name, t] of Object.entries(data.tables)) {
    const cols = pks.get(name);
    if (!cols) continue;
    const seen = new Set<string>();
    let dup = 0;
    for (const r of t.rows) {
      const k = cols.map((c) => String(r[c])).join("|");
      if (seen.has(k)) dup++;
      seen.add(k);
    }
    if (dup) errors.push(`ตาราง ${name}: รหัสซ้ำ ${dup} แถว`);
  }

  // 4. Every reference between rows points at a row that exists (Test 14 "ความสัมพันธ์ของข้อมูล").
  const ids = new Map<string, Set<string>>();
  const idsOf = (t: string) => {
    if (!ids.has(t))
      ids.set(
        t,
        new Set((data.tables[t]?.rows ?? []).map((r) => String(r.id))),
      );
    return ids.get(t)!;
  };
  for (const ref of await referenceList()) {
    const parentIds = idsOf(ref.parent);
    const broken = (data.tables[ref.table]?.rows ?? []).filter(
      (r) => r[ref.column] != null && !parentIds.has(String(r[ref.column])),
    );
    if (broken.length) {
      const sample = broken
        .slice(0, MAX_LISTED)
        .map((r) => String(r.id ?? r[ref.column]))
        .join(", ");
      errors.push(
        `${ref.table}.${ref.column} อ้างถึง ${ref.parent} ที่ไม่มีอยู่ ${broken.length} แถว (เช่น ${sample})`,
      );
    }
  }

  // 5. Stock ledger arithmetic and balances (the ledger is the source of truth for quantity on hand).
  const sums = new Map<string, Prisma.Decimal>();
  let badRows = 0;
  for (const tx of data.tables.stock_transactions?.rows ?? []) {
    if (!D(tx.qty_before).plus(D(tx.qty_change)).equals(D(tx.qty_after)))
      badRows++;
    const m = String(tx.material_id);
    sums.set(m, (sums.get(m) ?? new Prisma.Decimal(0)).plus(D(tx.qty_change)));
  }
  if (badRows)
    errors.push(
      `ประวัติสต็อก ${badRows} รายการคำนวณไม่ถูกต้อง (ยอดก่อน + เปลี่ยนแปลง ≠ ยอดหลัง)`,
    );
  const mismatched = (data.tables.materials?.rows ?? []).filter(
    (m) => !D(m.quantity_on_hand).equals(sums.get(String(m.id)) ?? 0),
  );
  if (mismatched.length) {
    errors.push(
      `ยอดคงเหลือวัสดุ ${mismatched.length} รายการไม่ตรงกับผลรวมประวัติการเคลื่อนไหว (เช่น ${mismatched
        .slice(0, MAX_LISTED)
        .map((m) => m.code)
        .join(", ")})`,
    );
  }

  // 6. Files: present and unchanged.
  let missing = 0;
  let corrupt = 0;
  for (const a of data.tables.attachments?.rows ?? []) {
    const b64 = data.files[String(a.storage_key)];
    if (b64 == null) {
      missing++;
      continue;
    }
    if (
      a.sha256 &&
      createHash("sha256").update(Buffer.from(b64, "base64")).digest("hex") !==
        a.sha256
    )
      corrupt++;
  }
  if (corrupt) errors.push(`ไฟล์แนบ ${corrupt} ไฟล์เสียหาย (ค่าตรวจสอบไม่ตรง)`);
  if (missing)
    warnings.push(
      `ไม่มีไฟล์แนบ ${missing} ไฟล์ในไฟล์สำรอง (ข้อมูลยังกู้คืนได้ แต่เปิดไฟล์เหล่านั้นไม่ได้)`,
    );

  // 7. Someone must be able to sign in and manage the system afterwards.
  const permId = (data.tables.permissions?.rows ?? []).find(
    (p) => p.code === "backup:manage",
  )?.id;
  const roleIds = new Set(
    (data.tables.role_permissions?.rows ?? [])
      .filter((rp) => rp.permission_id === permId)
      .map((rp) => String(rp.role_id)),
  );
  const userIds = new Set(
    (data.tables.user_roles?.rows ?? [])
      .filter((ur) => roleIds.has(String(ur.role_id)))
      .map((ur) => String(ur.user_id)),
  );
  if (
    !(data.tables.users?.rows ?? []).some(
      (u) => u.is_active && userIds.has(String(u.id)),
    )
  ) {
    errors.push(
      "ไม่มีผู้ใช้ที่ใช้งานได้และมีสิทธิ์สำรอง/กู้คืนข้อมูล — กู้คืนแล้วจะไม่มีใครจัดการระบบได้",
    );
  }
  return report();
}

async function loadBackup(fileName: string) {
  const full = safeBackupPath(fileName);
  if (!existsSync(full)) throw notFound("ไฟล์สำรอง");
  return parseBackup(await readFile(full));
}

export async function validateBackup(
  actor: Actor,
  fileName: string,
): Promise<ValidationReport> {
  assertCan(actor, "backup:manage");
  return validateBackupFile(fileName);
}

/** Validation without a permission check, for trusted callers (restore itself, the CLI). */
export async function validateBackupFile(
  fileName: string,
): Promise<ValidationReport> {
  const { data, error } = await loadBackup(fileName);
  if (!data)
    return {
      ok: false,
      fileName,
      createdAt: null,
      createdBy: null,
      counts: {},
      files: 0,
      errors: [error!],
      warnings: [],
    };
  return validateBackupData(data, fileName);
}

/* ------------------------------------------------------------------ restore */

/** Parents before children inside a self-referencing table (locations.parent_id). */
function parentsFirst(rows: Row[], col: string) {
  const ids = new Set(rows.map((r) => String(r.id)));
  const done = new Set<string>();
  const out: Row[] = [];
  let pending = rows;
  while (pending.length) {
    const next = pending.filter(
      (r) =>
        r[col] != null && ids.has(String(r[col])) && !done.has(String(r[col])),
    );
    const ready = pending.filter((r) => !next.includes(r));
    if (ready.length === 0) throw invalid(`พบการอ้างอิงวนซ้ำใน ${col}`);
    for (const r of ready) {
      out.push(r);
      done.add(String(r.id));
    }
    pending = next;
  }
  return out;
}

/**
 * Replace all data with the backup. The current data is backed up first (pre-restore-*.json.gz), and the
 * whole replacement is one transaction — any failure leaves the database exactly as it was.
 */
export async function restoreBackup(
  actor: Actor | JobActor,
  fileName: string,
  opts: { skipPermission?: boolean } = {},
) {
  if (!opts.skipPermission) assertCan(actor as Actor, "backup:manage");
  const { data, error } = await loadBackup(fileName);
  if (!data) throw invalid(error!);
  const check = await validateBackupData(data, fileName);
  if (!check.ok)
    throw new AppError(
      "BACKUP_INVALID",
      "ไฟล์สำรองไม่ผ่านการตรวจสอบ",
      422,
      check.errors,
    );

  const running = await prisma.backupJob.findFirst({
    where: {
      kind: "RESTORE",
      status: "RUNNING",
      startedAt: { gt: new Date(Date.now() - 30 * 60_000) },
    },
  });
  if (running)
    throw new AppError("RESTORE_RUNNING", "มีการกู้คืนข้อมูลกำลังดำเนินการอยู่", 409);

  const safety = await createBackup(actor, {
    prefix: "pre-restore",
    skipPermission: true,
  });
  const job = await prisma.backupJob.create({
    data: { kind: "RESTORE", status: "RUNNING", fileName, actorId: actor.id },
  });
  try {
    await prisma.$transaction(
      async (tx) => {
        await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext('equipmanage-restore'))`;
        const current = await currentTables(tx);
        const names = [...current.keys()];
        // TRUNCATE skips the row-level append-only triggers by design; sessions/idempotency keys reference users.
        await tx.$executeRawUnsafe(
          `TRUNCATE ${[...names, "sessions", "idempotency_keys"].map((n) => `"${n}"`).join(", ")}`,
        );
        const self = (await dbForeignKeys(tx)).filter(
          (f) => f.child === f.parent,
        );
        for (const name of await insertOrder(names, tx)) {
          let rows = data.tables[name].rows;
          if (rows.length === 0) continue;
          const selfCol = self.find((f) => f.child === name)?.col;
          if (selfCol) rows = parentsFirst(rows, selfCol);
          const cols = data.tables[name].columns
            .map((c) => `"${c.name}"`)
            .join(", ");
          for (let i = 0; i < rows.length; i += 1000) {
            const chunk = JSON.stringify(rows.slice(i, i + 1000));
            await tx.$executeRawUnsafe(
              `INSERT INTO "${name}" (${cols}) SELECT ${cols} FROM jsonb_populate_recordset(NULL::"${name}", $1::jsonb)`,
              chunk,
            );
          }
        }
        // Prove the copy: same row counts as the file.
        for (const name of names) {
          const [{ n }] = await tx.$queryRawUnsafe<{ n: number }[]>(
            `SELECT count(*)::int n FROM "${name}"`,
          );
          if (n !== data.tables[name].rows.length)
            throw new Error(
              `${name}: ${n} แถว แต่ไฟล์มี ${data.tables[name].rows.length} แถว`,
            );
        }
        await writeAudit(tx, actor, {
          action: "RESTORE",
          module: "backup",
          refId: job.id,
          refDocNo: fileName,
          newValue: { counts: check.counts, safetyBackup: safety.fileName },
        });
      },
      { timeout: 600_000, maxWait: 30_000 },
    );
  } catch (e) {
    await prisma.backupJob.update({
      where: { id: job.id },
      data: {
        status: "FAILED",
        detail: { error: String(e), safetyBackup: safety.fileName },
        finishedAt: new Date(),
      },
    });
    throw e instanceof AppError
      ? e
      : new AppError(
          "RESTORE_FAILED",
          "กู้คืนข้อมูลไม่สำเร็จ ข้อมูลเดิมไม่ถูกเปลี่ยนแปลง",
          500,
          [String(e instanceof Error ? e.message : e)],
        );
  }

  // Files after the commit: write only what is missing; existing uploads are never overwritten or deleted.
  let written = 0;
  for (const [key, b64] of Object.entries(data.files)) {
    const full = path.join(uploadRoot(), key);
    if (!path.resolve(full).startsWith(uploadRoot() + path.sep)) continue; // no path traversal from a crafted file
    if (existsSync(full)) continue;
    await mkdir(path.dirname(full), { recursive: true });
    await writeFile(full, Buffer.from(b64, "base64"));
    written++;
  }
  const detail = {
    counts: check.counts,
    filesWritten: written,
    safetyBackup: safety.fileName,
    warnings: check.warnings,
  };
  await prisma.backupJob.update({
    where: { id: job.id },
    data: { status: "SUCCEEDED", detail, finishedAt: new Date() },
  });
  return { jobId: job.id, ...detail };
}

/* ------------------------------------------------------------------ second copy (off this disk) */

const settingsCopyDir = async () =>
  (
    await prisma.companySetting.findUnique({
      where: { id: 1 },
      select: { backupCopyDir: true },
    })
  )?.backupCopyDir?.trim() || null;

/** Throws a Thai message unless `dir` is an absolute folder this server can write to (a test file is written and removed). */
export async function checkCopyDir(dir: string) {
  if (!path.isAbsolute(dir))
    throw invalid("กรุณาระบุตำแหน่งโฟลเดอร์เต็ม เช่น D:\\EquipManage-Backup");
  const full = path.resolve(dir);
  const rel = path.relative(backupDir(), full);
  if (rel === "" || (!rel.startsWith("..") && !path.isAbsolute(rel)))
    throw invalid("โฟลเดอร์สำเนาต้องอยู่นอกโฟลเดอร์ backups ของระบบ");
  try {
    await mkdir(full, { recursive: true });
    const probe = path.join(full, `.equipmanage-write-test-${Date.now()}`);
    await writeFile(probe, "ok");
    await unlink(probe);
  } catch (e) {
    throw invalid(
      `เขียนไฟล์ลงโฟลเดอร์นี้ไม่ได้ (${(e as NodeJS.ErrnoException).code ?? "ERROR"}) · ตรวจว่าไดรฟ์เสียบอยู่และมีสิทธิ์เขียน`,
    );
  }
  return full;
}

/**
 * Copy a finished backup to the second folder and keep the newest N there too. Never fails the backup itself:
 * the result (copiedTo or copyError) is stored on the job, and a failed copy raises the backup alert.
 */
async function copyOffDisk(
  fileName: string,
): Promise<{ copiedTo: string } | { copyError: string } | null> {
  const dir = await settingsCopyDir();
  if (!dir) return null;
  try {
    await mkdir(dir, { recursive: true });
    await copyFile(path.join(backupDir(), fileName), path.join(dir, fileName));
    await access(path.join(dir, fileName), FS.R_OK);
    const names = (await readdir(dir))
      .filter((n) => n.startsWith("backup-") && FILE_RE.test(n))
      .sort()
      .reverse();
    for (const n of names.slice(keepCount()))
      await unlink(path.join(dir, n)).catch(() => {});
    return { copiedTo: dir };
  } catch (e) {
    return {
      copyError: `คัดลอกไปที่ ${dir} ไม่สำเร็จ: ${(e as NodeJS.ErrnoException).code ?? String(e)}`,
    };
  }
}

export const backupSettingsSchema = z.object({
  backupCopyDir: z.string().trim().max(400).optional().default(""),
});

export async function updateBackupSettings(
  actor: Actor,
  input: z.input<typeof backupSettingsSchema>,
) {
  assertCan(actor, "backup:manage");
  const { backupCopyDir } = backupSettingsSchema.parse(input);
  const dir = backupCopyDir ? await checkCopyDir(backupCopyDir) : null;
  await prisma.$transaction(async (tx) => {
    const before = await tx.companySetting.findUnique({
      where: { id: 1 },
      select: { backupCopyDir: true },
    });
    await tx.companySetting.update({
      where: { id: 1 },
      data: { backupCopyDir: dir, updatedById: actor.id },
    });
    await writeAudit(tx, actor, {
      action: "UPDATE",
      module: "backup",
      refId: "settings",
      refDocNo: "ตั้งค่าสำรองอัตโนมัติ",
      oldValue: before ?? undefined,
      newValue: { backupCopyDir: dir },
    });
  });
  return { backupCopyDir: dir };
}

/** What the backup page and the overdue alert need: the last good backup, the last automatic one, and the copy result. */
export async function backupHealth(now = new Date()) {
  const [lastOk, lastAuto, copyDir] = await Promise.all([
    prisma.backupJob.findFirst({
      where: { kind: "BACKUP", status: "SUCCEEDED" },
      orderBy: { startedAt: "desc" },
    }),
    prisma.backupJob.findFirst({
      where: { kind: "BACKUP", actorId: SYSTEM_ACTOR.id },
      orderBy: { startedAt: "desc" },
    }),
    settingsCopyDir(),
  ]);
  const d = (lastOk?.detail ?? {}) as { copiedTo?: string; copyError?: string };
  const hours = lastOk
    ? (now.getTime() - lastOk.startedAt.getTime()) / 3_600_000
    : null;
  return {
    lastOk: lastOk
      ? {
          at: lastOk.startedAt,
          fileName: lastOk.fileName,
          copiedTo: d.copiedTo ?? null,
          copyError: d.copyError ?? null,
        }
      : null,
    lastAuto: lastAuto
      ? { at: lastAuto.startedAt, status: lastAuto.status }
      : null,
    copyDir,
    hoursSince: hours,
    overdue: hours == null || hours > OVERDUE_HOURS,
  };
}
/** No successful backup for this long raises the alert (two missed days at two backups a day). */
export const OVERDUE_HOURS = 48;

/* ------------------------------------------------------------------ history */

export async function listBackupJobs(limit = 30) {
  const jobs = await prisma.backupJob.findMany({
    orderBy: { startedAt: "desc" },
    take: limit,
  });
  const users = await prisma.user.findMany({
    where: { id: { in: [...new Set(jobs.map((j) => j.actorId))] } },
    select: { id: true, fullName: true },
  });
  const name = new Map(users.map((u) => [u.id, u.fullName]));
  return jobs.map((j) => ({
    ...j,
    actorName:
      j.actorId === "system"
        ? SYSTEM_ACTOR.fullName
        : (name.get(j.actorId) ?? "-"),
  }));
}
