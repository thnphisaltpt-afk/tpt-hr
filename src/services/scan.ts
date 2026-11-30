import { createHash, randomBytes } from "node:crypto";
import { z } from "zod";
import { inTransaction, prisma } from "@/lib/db";
import { assertCan, type Actor } from "@/lib/authz";
import { AppError, notFound } from "@/lib/errors";
import { writeAudit } from "@/lib/audit";
import { bangkokNow } from "@/lib/clock";
import { hrSettings } from "@/lib/hr-settings";
import { parseBadge, scanDirection } from "@/lib/attendance";
import { dayOf } from "@/lib/workday";
import { clock } from "./time";

const hashToken = (t: string) => createHash("sha256").update(t).digest("hex");
/** A scan within this many ms of the same person's last entry is the same scan read twice. */
const REPEAT_MS = 60_000;
/** Scans queued while the network was down are accepted for this long. */
const QUEUE_MAX_MS = 12 * 3_600_000;

// ───────────────────────── Devices ─────────────────────────

export const deviceSchema = z.object({
  name: z.string().trim().min(1, "กรุณาตั้งชื่อเครื่อง").max(60),
  siteId: z.string().min(1, "กรุณาเลือกไซต์"),
});

/**
 * Register a scanner (tablet, phone, PC at the entrance). The token is returned once, inside the pairing link the
 * device opens; only its hash is stored. The device then scans without anyone being signed in on it.
 */
export async function registerDevice(actor: Actor, input: z.input<typeof deviceSchema>) {
  assertCan(actor, "time:devices", "ลงทะเบียนเครื่องสแกน");
  const d = deviceSchema.parse(input);
  const token = randomBytes(24).toString("base64url");
  return inTransaction(async (tx) => {
    if (!(await tx.site.findUnique({ where: { id: d.siteId } }))) throw notFound("ไซต์งาน");
    const dev = await tx.scanDevice.create({ data: { name: d.name, siteId: d.siteId, tokenHash: hashToken(token), createdById: actor.id } });
    await writeAudit(tx, actor, { action: "CREATE", module: "scan_device", refId: dev.id, refDocNo: dev.name });
    return { id: dev.id, name: dev.name, token };
  });
}

/** Stop a device at once (lost or replaced); its scans already recorded stay. */
export async function setDeviceActive(actor: Actor, id: string, isActive: boolean) {
  assertCan(actor, "time:devices", "จัดการเครื่องสแกน");
  return inTransaction(async (tx) => {
    const dev = await tx.scanDevice.findUnique({ where: { id } });
    if (!dev) throw notFound("เครื่องสแกน");
    await tx.scanDevice.update({ where: { id }, data: { isActive } });
    await writeAudit(tx, actor, { action: isActive ? "UPDATE" : "CANCEL", module: "scan_device", refId: id, refDocNo: dev.name, newValue: { isActive } });
    return { ok: true };
  });
}

export async function listDevices(actor: Actor) {
  assertCan(actor, "time:devices", "ดูเครื่องสแกน");
  return prisma.scanDevice.findMany({ orderBy: [{ isActive: "desc" }, { name: "asc" }], include: { site: { select: { name: true } }, _count: { select: { timeLogs: true } } } });
}

/** The device a token belongs to, or a 401 the kiosk shows as "เครื่องนี้ยังไม่ได้ลงทะเบียน". */
export async function deviceByToken(token: string | null) {
  const dev = token ? await prisma.scanDevice.findUnique({ where: { tokenHash: hashToken(token) }, include: { site: true } }) : null;
  if (!dev || !dev.isActive) throw new AppError("DEVICE_NOT_REGISTERED", "เครื่องนี้ยังไม่ได้ลงทะเบียน หรือถูกยกเลิกแล้ว กรุณาให้ HR ลงทะเบียนเครื่องใหม่", 401);
  return dev;
}

// ───────────────────────── Scanning a badge ─────────────────────────

export const scanSchema = z.object({
  raw: z.string().max(500),
  mode: z.enum(["AUTO", "IN", "OUT"]).default("AUTO"),
  /** Device clock when the badge was read (ISO). For a scan sent late from the offline queue it sets the time. */
  scannedAt: z.string().datetime().optional(),
  queued: z.boolean().default(false),
});

export type ScanOutcome = "ok" | "warn" | "bad";
export interface ScanResult {
  outcome: ScanOutcome;
  message: string;
  employee?: { code: string; fullName: string; department: string | null };
  kind?: "IN" | "OUT";
  time?: string;
  status?: string;
}

/**
 * One badge read at a scanner (old tcHandle). The server decides, not the device:
 *  - the badge must be "HRQR|<code>|<key>" with the employee's current key (a reissued badge stops at once);
 *  - direction: the chosen mode, else the scan windows (05:00–11:59 in, 12:00–23:59 out), else in-then-out;
 *  - the same person read again within a minute is "สแกนซ้ำ", a second IN/OUT that day is refused, and the
 *    database's one-IN-one-OUT rule settles two scanners reading the same badge at the same moment;
 *  - time is the server's, except for scans the device queued while offline, which keep the time they were read.
 */
export async function scanBadge(token: string | null, input: z.input<typeof scanSchema>, now = new Date()): Promise<ScanResult> {
  const dev = await deviceByToken(token);
  const d = scanSchema.parse(input);
  const deviceAt = d.scannedAt ? new Date(d.scannedAt) : null;
  const queued = d.queued && !!deviceAt && deviceAt <= now && now.getTime() - deviceAt.getTime() <= QUEUE_MAX_MS;
  await prisma.scanDevice.update({
    where: { id: dev.id },
    data: { lastSeenAt: now, ...(!d.queued && deviceAt ? { clockSkewS: Math.round((deviceAt.getTime() - now.getTime()) / 1000) } : {}) },
  });

  const badge = parseBadge(d.raw);
  if (!badge) return { outcome: "bad", message: "QR นี้ไม่ใช่บัตรลงเวลาของบริษัท" };
  const emp = await prisma.employee.findUnique({ where: { code: badge.code }, include: { department: { select: { name: true } } } });
  if (!emp || emp.status !== "ACTIVE") return { outcome: "bad", message: `ไม่พบพนักงานรหัส ${badge.code}` };
  const who = { code: emp.code, fullName: emp.fullName, department: emp.department?.name ?? null };
  if (badge.key !== emp.qrKey) return { outcome: "bad", message: "QR นี้ถูกยกเลิกแล้ว กรุณาติดต่อ HR", employee: who };

  const at = bangkokNow(queued ? deviceAt! : now);
  const logs = await prisma.timeLog.findMany({ where: { employeeId: emp.id, workDate: dayOf(at.date) } });
  const last = logs.reduce<Date | null>((m, l) => {
    const t = l.scannedAt ?? l.createdAt;
    return t > (m ?? new Date(0)) ? t : m;
  }, null);
  if (!queued && last && now.getTime() - last.getTime() < REPEAT_MS) return { outcome: "warn", message: "สแกนซ้ำ — บันทึกไปแล้วเมื่อสักครู่", employee: who };

  const hasIn = logs.some((l) => l.kind === "IN");
  const hasOut = logs.some((l) => l.kind === "OUT");
  let kind: "IN" | "OUT";
  if (d.mode !== "AUTO") kind = d.mode;
  else {
    const dir = scanDirection(at.time, (await hrSettings()).scanWindow);
    if (dir === "NONE") return { outcome: "bad", message: `นอกเวลาสแกน (${at.time} น.)`, employee: who };
    if (dir) kind = dir;
    else if (hasIn && hasOut) return { outcome: "warn", message: "วันนี้ลงเวลาเข้าและออกครบแล้ว", employee: who };
    else kind = hasIn ? "OUT" : "IN";
  }
  if (kind === "IN" && hasIn) return { outcome: "warn", message: "ลงเวลาเข้างานวันนี้แล้ว", employee: who };
  if (kind === "OUT" && hasOut) return { outcome: "warn", message: "ลงเวลาออกงานวันนี้แล้ว", employee: who };

  try {
    const r = await clock(null, { employeeId: emp.id, kind, workDate: at.date, time: at.time }, { method: "QR", device: { id: dev.id, name: dev.name }, now });
    return {
      outcome: r.status === "ปกติ" ? "ok" : "warn",
      message: `${kind === "IN" ? "เข้างาน" : "ออกงาน"} ${at.time} น.${r.status === "ปกติ" ? "" : ` · ${r.status}`}${queued ? " (ส่งจากคิวออฟไลน์)" : ""}`,
      employee: who,
      kind,
      time: at.time,
      status: r.status,
    };
  } catch (e) {
    if (e instanceof AppError && e.status < 500) return { outcome: e.code === "ALREADY_CLOCKED" ? "warn" : "bad", message: e.message, employee: who };
    throw e;
  }
}
