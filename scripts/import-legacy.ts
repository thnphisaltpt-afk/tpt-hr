import "dotenv/config";
import { readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { Prisma, PrismaClient, type ClockMethod } from "@prisma/client";
import { seedBase } from "../prisma/seed-base";
import { LEGACY_PLACEHOLDER } from "../src/lib/auth/password";
import { deleteStoredFile, saveFile } from "../src/lib/storage";

/**
 * Import the old single-file HR app's data (hr-data.json, written by its server.ps1) into this database.
 *
 *   npx tsx scripts/import-legacy.ts <path to hr-data.json> [--dry-run]
 *
 * - Runs on an empty HR database only (no employees yet), and all in one transaction: either everything is imported
 *   and every count checks out, or nothing is.
 * - Keeps what people already rely on: user names and passwords (the old hash is checked on each user's first sign-in,
 *   then replaced by bcrypt), and every employee's QR key, so badges already handed out keep working.
 * - Photos and document scans become attachments (files under UPLOAD_DIR).
 * - Prints a report and writes import-report-<time>.json next to the input. The report holds counts and notes only,
 *   never personal data, so it can be shared.
 * --dry-run does all of the above and then rolls the database back (and deletes the files it wrote).
 */

type Json = Record<string, unknown>;
type LegacyEmp = {
  id: number; code: string; name: string; nick?: string; pos?: string; posA?: unknown; dept?: string; type: "M" | "D";
  pay: number | string; allow?: number | string; dil?: number | string; site?: string; nid?: string; bd?: string; hire?: string;
  tel?: string; addr?: string; img?: Record<string, string>; imgm?: Record<string, { name?: string }>; qk: string;
  files?: { id: number; name?: string; data: string; cat?: string | null }[]; noSso?: string;
};
type LegacyUser = { u: string; n: string; h: string; role: string; builtin?: number; perm?: string[]; ro?: string[]; req?: string; st?: string };

const THAI_MONTH: Record<string, number> = {
  มกราคม: 1, กุมภาพันธ์: 2, มีนาคม: 3, เมษายน: 4, พฤษภาคม: 5, มิถุนายน: 6,
  กรกฎาคม: 7, สิงหาคม: 8, กันยายน: 9, ตุลาคม: 10, พฤศจิกายน: 11, ธันวาคม: 12,
};
const IMG_KIND: Record<string, string> = { photo: "photo", id: "id_card", house: "house_reg", app: "application" };
const CHART: Record<string, string> = { m: "MANAGEMENT", w: "WORK", i: "INTERN" };
const METHOD: Record<string, ClockMethod> = {
  GPS: "GPS",
  "QR Code": "QR",
  "QR Code (กำหนดเวลาเอง)": "QR_SET_TIME",
  ตารางมาทำงาน: "TABLE",
  ลงหลายคน: "BULK",
  คีย์เอง: "MANUAL",
};

const day = (ymd: string) => new Date(`${ymd}T00:00:00Z`);
const isYmd = (s: unknown): s is string => typeof s === "string" && /^\d{4}-\d{2}-\d{2}$/.test(s);
const optDay = (s: unknown) => (isYmd(s) ? day(s) : null);
const text = (s: unknown) => (typeof s === "string" && s.trim() ? s.trim() : null);
const num = (v: unknown) => (v === "" || v == null ? 0 : Number(v));
/** "6 พฤศจิกายน 2569" → 2026-11-06. */
function thaiDate(s: string) {
  const m = s.trim().match(/^(\d{1,2})\s+(\S+)\s+(\d{4})$/);
  if (!m || !THAI_MONTH[m[2]]) return isYmd(s) ? day(s) : null;
  return day(`${Number(m[3]) - 543}-${String(THAI_MONTH[m[2]]).padStart(2, "0")}-${m[1].padStart(2, "0")}`);
}
/** Name without the title, for matching a user account to an employee. */
const bareName = (s: string) => s.replace(/^(นาย|นางสาว|นาง|น\.ส\.)\s*/, "").replace(/\s+/g, " ").trim();
const dataUri = (s: unknown) => {
  const m = typeof s === "string" ? s.match(/^data:[^;]+;base64,(.+)$/s) : null;
  return m ? Buffer.from(m[1], "base64") : null;
};

export interface ImportReport {
  counts: Record<string, [number, number]>;
  notes: string[];
}

/** Visible text of an HTML fragment, one paragraph per line (for hand-edited old documents). */
export function htmlToText(html: string) {
  return html
    .replace(/<(script|style)[\s\S]*?<\/\1>/gi, "")
    .replace(/<br\s*\/?>/gi, "\n")
    .replace(/<\/(p|div|h[1-6]|tr|li|table)>/gi, "\n")
    .replace(/<[^>]+>/g, "")
    .replace(/&nbsp;/g, " ").replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&amp;/g, "&")
    .split("\n").map((l) => l.replace(/[ \t]+/g, " ").trim()).filter(Boolean).join("\n");
}

/** Import one hr-data.json (see the header). Returns the report; throws (with nothing saved) on any problem. */
export async function importLegacy(file: string, opts: { dryRun?: boolean; reportFile?: boolean } = {}): Promise<ImportReport> {
  const dryRun = !!opts.dryRun;

  const outer = JSON.parse(readFileSync(file, "utf8")) as { hrapp?: string; hrusers?: string };
  if (typeof outer.hrapp !== "string" || typeof outer.hrusers !== "string") throw new Error("ไม่ใช่ไฟล์ hr-data.json ของระบบ HR เดิม (ไม่มี hrapp / hrusers)");
  const A = JSON.parse(outer.hrapp) as Json;
  const U = JSON.parse(outer.hrusers) as LegacyUser[];
  const emps = (A.emps ?? []) as LegacyEmp[];
  const logs = (A.logs ?? []) as Json[];
  const leaves = (A.leave ?? []) as Json[];
  const ots = (A.ots ?? []) as Json[];
  const hols = (A.hol ?? []) as { d: string; n: string }[];
  const warns = (A.warns ?? []) as Json[];
  const dh = (A.dh ?? []) as Json[];
  const org = (A.org ?? []) as Json[];
  const sites = (A.sites ?? {}) as Record<string, Json>;
  const sched = (A.sched ?? {}) as Record<string, string>;
  const pov = (A.pov ?? {}) as Record<string, Json>;
  const wsh = (A.wsh ?? {}) as Record<string, { r?: unknown; pay?: string }>;
  const arch = (A.arch ?? {}) as Record<string, Json>;
  const jobs = (A.jobs ?? []) as Json[];
  const zones = (A.zones ?? []) as { n: string; c: string }[];
  const adv = (A.adv ?? []) as Json[];
  const trn = (A.trn ?? []) as Json[];
  const notes: string[] = [];
  if (ots.length) notes.push(`มีคำขอ OT ${ots.length} รายการในไฟล์ (สคริปต์รุ่นนี้ยังไม่นำเข้า OT)`);
  if (adv.length) notes.push(`มีเงินเบิก ${adv.length} รายการในไฟล์ (สคริปต์รุ่นนี้ยังไม่นำเข้าเงินเบิก)`);

  const prisma = new PrismaClient();
  const written: string[] = [];
  /** Save an image/PDF from a data: URI under UPLOAD_DIR; returns the attachment fields. */
  const store = async (uri: unknown) => {
    const bytes = dataUri(uri);
    if (!bytes) return null;
    const f = await saveFile(bytes);
    written.push(f.storageKey);
    return f;
  };

  try {
    if (await prisma.employee.count()) throw new Error("ฐานข้อมูลนี้มีพนักงานอยู่แล้ว — นำเข้าได้เฉพาะฐานข้อมูลใหม่ที่ยังว่าง");
    await seedBase(prisma);

    // Files first (outside the transaction); they are deleted again if the import fails or is a dry run.
    const empFiles = new Map<number, { kind: string; name: string; f: NonNullable<Awaited<ReturnType<typeof store>>> }[]>();
    for (const e of emps) {
      const list: { kind: string; name: string; f: NonNullable<Awaited<ReturnType<typeof store>>> }[] = [];
      for (const [k, v] of Object.entries(e.img ?? {})) {
        const f = await store(v);
        if (f) list.push({ kind: IMG_KIND[k] ?? "document", name: e.imgm?.[k]?.name || `${k}.jpg`, f });
      }
      for (const x of e.files ?? []) {
        const f = await store(x.data);
        if (f) list.push({ kind: x.cat ? (IMG_KIND[x.cat] ?? "document") : "document", name: x.name || "file", f });
      }
      empFiles.set(e.id, list);
    }
    const orgFiles = new Map<unknown, NonNullable<Awaited<ReturnType<typeof store>>>>();
    for (const o of org) {
      const f = await store(o.img);
      if (f) orgFiles.set(o.id, f);
    }
    const trnFiles = new Map<unknown, NonNullable<Awaited<ReturnType<typeof store>>>>();
    for (const r of trn) {
      const f = await store(r.img);
      if (f) trnFiles.set(r.id, f);
    }
    const expectedFiles = [...empFiles.values()].reduce((n, l) => n + l.length, 0) + orgFiles.size + trnFiles.size;

    const report = await prisma.$transaction(
      async (tx) => {
        // Departments from the names used on employees.
        const deptNames = [...new Set(emps.map((e) => text(e.dept)).filter((d): d is string => !!d))].sort();
        const dept = new Map<string, string>();
        for (const [i, name] of deptNames.entries()) dept.set(name, (await tx.department.create({ data: { code: `D${String(i + 1).padStart(2, "0")}`, name } })).id);

        const site = new Map<string, { id: string; name: string }>();
        for (const [code, s] of Object.entries(sites)) {
          const row = await tx.site.create({
            data: {
              code,
              name: text(s.n) ?? code,
              latitude: s.lat == null || s.lat === "" ? null : new Prisma.Decimal(Number(s.lat).toFixed(6)),
              longitude: s.lng == null || s.lng === "" ? null : new Prisma.Decimal(Number(s.lng).toFixed(6)),
              radiusM: Math.round(num(s.r)) || 200,
              startTime: text(s.start) ?? "08:00",
              endTime: text(s.end) ?? "16:45",
              graceMinutes: Math.round(num(s.grace)),
              roundOutTo1700: !!s.wt1650,
            },
          });
          site.set(code, { id: row.id, name: row.name });
        }
        const siteByName = new Map([...site.values()].map((s) => [s.name, s.id]));

        for (const [i, z] of zones.entries()) await tx.zone.create({ data: { name: z.n, color: z.c, sortOrder: i } });

        // Users (before employees, so an employee can be linked to their account).
        const roleId = new Map((await tx.role.findMany()).map((r) => [r.code, r.id]));
        const userId = new Map<string, string>();
        const userByBareName = new Map<string, string[]>();
        for (const u of U) {
          const pending = u.st === "P";
          const code = u.builtin ? "ADMIN" : u.role === "HR" ? "HR" : "EMPLOYEE";
          const row = await tx.user.create({
            data: {
              username: u.u,
              fullName: text(u.n) ?? u.u,
              passwordHash: LEGACY_PLACEHOLDER,
              legacyPasswordHash: u.h,
              isActive: !pending,
              signupRequestedAt: pending && isYmd(u.req) ? day(u.req) : pending ? new Date() : null,
            },
          });
          await tx.userRole.create({ data: { userId: row.id, roleId: roleId.get(code)! } });
          userId.set(u.u, row.id);
          if (code === "EMPLOYEE") {
            const k = bareName(u.n ?? "");
            userByBareName.set(k, [...(userByBareName.get(k) ?? []), row.id]);
          }
          if (code === "EMPLOYEE" && !(u.perm ?? []).includes("lv"))
            notes.push(`บัญชี ${u.u}: ระบบเดิมไม่ได้ให้สิทธิ์หน้าการลา ระบบใหม่ให้พนักงานทุกคนแจ้งลาได้ (ปรับได้ที่ บทบาทและสิทธิ์)`);
        }

        const emp = new Map<number, string>();
        let linked = 0;
        for (const e of emps) {
          const match = userByBareName.get(bareName(e.name)) ?? [];
          const row = await tx.employee.create({
            data: {
              legacyId: e.id,
              code: e.code,
              fullName: e.name.trim(),
              nickname: text(e.nick),
              position: text(e.pos) === "-" ? null : text(e.pos),
              // "posA" in the old app is the position allowance in baht (ค่าตำแหน่ง), not a second title.
              positionAllowance: num(e.posA),
              departmentId: e.dept ? (dept.get(e.dept.trim()) ?? null) : null,
              siteId: e.site ? (site.get(e.site)?.id ?? null) : null,
              payType: e.type === "M" ? "MONTHLY" : "DAILY",
              payRate: num(e.pay),
              allowance: num(e.allow),
              diligence: num(e.dil),
              noSocialSecurity: !!text(e.noSso),
              nationalId: text(e.nid),
              birthDate: optDay(e.bd),
              phone: text(e.tel),
              address: text(e.addr),
              hireDate: optDay(e.hire),
              qrKey: e.qk,
              docChecklist: ((A.docs as Record<string, unknown> | undefined)?.[String(e.id)] as Prisma.InputJsonValue | undefined) ?? Prisma.JsonNull,
              userId: match.length === 1 ? match[0] : null,
            },
          });
          if (match.length === 1) linked++;
          emp.set(e.id, row.id);
          for (const a of empFiles.get(e.id) ?? []) {
            const att = await tx.attachment.create({ data: { module: "employee", refId: row.id, kind: a.kind, fileName: a.name.slice(0, 200), ...a.f } });
            if (a.kind === "photo") await tx.employee.update({ where: { id: row.id }, data: { photoId: att.id } });
          }
        }
        const unlinked = [...userByBareName.values()].flat().length - linked;
        if (unlinked > 0) notes.push(`บัญชีพนักงาน ${unlinked} บัญชีจับคู่กับแฟ้มพนักงานด้วยชื่อไม่ได้ — ผูกเองได้ที่ ตั้งค่า > ผู้ใช้งาน`);
        const E = (id: unknown) => {
          const v = emp.get(Number(id));
          if (!v) throw new Error(`อ้างถึงพนักงาน id ${String(id)} ที่ไม่มีในแฟ้มพนักงาน`);
          return v;
        };

        let otherSite = 0;
        await tx.timeLog.createMany({
          data: logs.map((l) => {
            const scan = String(l.scan ?? "");
            const base = scan.replace(/\s*\(แก้ไขโดย [^)]*\)\s*$/, "");
            const editedBy = scan.match(/\(แก้ไขโดย ([^)]*)\)/)?.[1];
            const name = text(l.site);
            const siteId = name ? (siteByName.get(name) ?? null) : null;
            if (name && !siteId) otherSite++;
            return {
              legacyId: BigInt(String(l.id)),
              employeeId: E(l.eid),
              workDate: day(String(l.d)),
              kind: l.t === "OUT" ? ("OUT" as const) : ("IN" as const),
              time: String(l.time),
              method: METHOD[base] ?? "MANUAL",
              siteId,
              siteName: name,
              status: text(l.st) ?? "ปกติ",
              latitude: l.lat == null || l.lat === "" ? null : new Prisma.Decimal(Number(l.lat).toFixed(6)),
              longitude: l.lng == null || l.lng === "" ? null : new Prisma.Decimal(Number(l.lng).toFixed(6)),
              workUnits: l.rg == null || l.rg === "" ? null : new Prisma.Decimal(String(l.rg)),
              note: [text(l.note), editedBy ? `แก้ไขโดย ${editedBy}` : null, METHOD[base] ? null : scan ? `ลงเวลาแบบ: ${scan}` : null].filter(Boolean).join(" · ") || null,
              reason: text(l.why),
            };
          }),
        });
        if (otherSite) notes.push(`เวลาทำงาน ${otherSite} รายการลงไว้ที่สถานที่ซึ่งไม่ตรงกับไซต์ปัจจุบัน (เช่น ชื่อไซต์เก่า) เก็บชื่อสถานที่ไว้ตามเดิม`);

        await tx.leaveRecord.createMany({
          data: leaves.map((l) => ({
            legacyId: BigInt(String(l.id)),
            employeeId: E(l.eid),
            type: String(l.t),
            fromDate: day(String(l.from)),
            toDate: day(String(l.to ?? l.from)),
            days: new Prisma.Decimal(String(l.days ?? 1)),
            note: text(l.note),
            status: "APPROVED" as const,
          })),
        });
        await tx.holiday.createMany({ data: hols.map((h) => ({ date: day(h.d), name: h.n })) });

        for (const w of warns)
          await tx.warningLetter.create({
            data: {
              legacyId: BigInt(String(w.id)),
              docNo: String(w.no),
              employeeId: E(w.eid),
              issuedByName: text(w.by) ?? "-",
              date: day(String(w.date)),
              type: String(w.type),
              level: Math.round(num(w.lvn)) || 1,
              levelText: text(w.lv) ?? "",
              incidentDate: optDay(w.inc),
              details: String(w.det ?? ""),
              status: w.st === "ACK" ? "ACKNOWLEDGED" : w.st === "REFUSED" ? "REFUSED" : w.st === "CANCEL" ? "CANCELLED" : "ISSUED",
              acknowledgedAt: optDay(w.ack),
              witness: text(w.wit),
              alertKey: text(w.key),
              suspendDays: w.sd ? Math.round(num(w.sd)) : null,
              suspendFrom: optDay(w.ss),
              suspendTo: optDay(w.se),
            },
          });

        let badDocDate = 0;
        await tx.hrDocument.createMany({
          data: dh.map((d) => {
            const date = thaiDate(String(d.date ?? ""));
            if (!date) badDocDate++;
            return {
              legacyId: BigInt(String(d.id)),
              docNo: String(d.no),
              type: String(d.t),
              employeeId: d.eid ? E(d.eid) : null,
              personName: text(d.name),
              date: date ?? day(new Date(Number(d.id)).toISOString().slice(0, 10)),
              // A document edited by hand in the old app keeps its edited wording (as plain text, never as HTML).
              snapshot: { ...((d.snap ?? {}) as Record<string, unknown>), ...(typeof d.html === "string" && d.html ? { _editedText: htmlToText(d.html) } : {}) } as Prisma.InputJsonValue,
            };
          }),
        });
        if (badDocDate) notes.push(`แบบฟอร์ม HR ${badDocDate} ฉบับอ่านวันที่ไม่ได้ ใช้วันที่สร้างรายการแทน`);

        // Org chart: create every box, then link parents (ids in the file are the old ones).
        const node = new Map<unknown, string>();
        for (const [i, o] of org.entries()) {
          const f = orgFiles.get(o.id);
          const row = await tx.orgNode.create({
            data: {
              legacyId: BigInt(String(o.id)),
              chart: CHART[String(o.c)] ?? String(o.c),
              title: String(o.t ?? ""),
              employeeId: o.eid ? E(o.eid) : null,
              personName: text(o.nm),
              phone: text(o.tel),
              email: text(o.mail),
              note: text(o.note),
              sortOrder: i,
            },
          });
          if (f) {
            const att = await tx.attachment.create({ data: { module: "org_node", refId: row.id, kind: "photo", fileName: "photo.jpg", ...f } });
            await tx.orgNode.update({ where: { id: row.id }, data: { photoId: att.id } });
          }
          node.set(o.id, row.id);
        }
        for (const o of org)
          if (o.p && node.has(o.p)) await tx.orgNode.update({ where: { id: node.get(o.id)! }, data: { parentId: node.get(o.p)! } });

        for (const r of trn) {
          const row = await tx.trainingRecord.create({
            data: {
              legacyId: BigInt(String(r.id)),
              employeeId: E(r.eid),
              course: String(r.c ?? ""),
              kind: text(r.k),
              provider: text(r.o),
              date: day(String(r.f)),
              toDate: optDay(r.t),
              hours: num(r.h) || null,
              cost: num(r.x) || null,
              certificateNo: text(r.no),
              expiryDate: optDay(r.exp),
            },
          });
          const f = trnFiles.get(r.id);
          if (f) {
            const att = await tx.attachment.create({ data: { module: "training", refId: row.id, kind: "certificate", fileName: "certificate.jpg", ...f } });
            await tx.trainingRecord.update({ where: { id: row.id }, data: { certificateId: att.id } });
          }
        }

        await tx.siteAssignment.createMany({
          data: Object.entries(sched).flatMap(([k, code]) => {
            const [eid, d] = k.split("|");
            const s = site.get(code);
            return s && isYmd(d) ? [{ employeeId: E(eid), date: day(d), siteId: s.id }] : [];
          }),
        });
        await tx.payrollAdjustment.createMany({
          data: Object.entries(pov).map(([k, values]) => {
            const [month, half, eid] = k.split("|");
            return { period: `${month}|${half}`, employeeId: E(eid), values: values as Prisma.InputJsonValue };
          }),
        });
        for (const [period, w] of Object.entries(wsh))
          await tx.wageSheet.create({ data: { period, rows: (w.r ?? {}) as Prisma.InputJsonValue, payDate: optDay(w.pay) } });
        for (const [month, x] of Object.entries(arch)) {
          const ed = (x.ed ?? null) as { at?: string; by?: string } | null;
          await tx.monthArchive.create({
            data: {
              month,
              version: Math.round(num(x.v)) || 1,
              rows: (x.rows ?? []) as Prisma.InputJsonValue,
              originalRows: (x.orig ?? Prisma.JsonNull) as Prisma.InputJsonValue,
              createdById: userId.get(String(x.by)) ?? null,
              createdAt: typeof x.at === "string" ? new Date(x.at) : undefined,
              editedById: ed?.by ? (userId.get(ed.by) ?? null) : null,
              editedAt: ed?.at ? new Date(ed.at) : null,
            },
          });
        }
        for (const j of jobs)
          await tx.jobWageSheet.create({
            data: {
              legacyId: Math.round(num(j.id)),
              name: String(j.name ?? ""),
              fromDate: day(String(j.d1)),
              toDate: day(String(j.d2 ?? j.d1)),
              multipliers: (j.mul ?? {}) as Prisma.InputJsonValue,
              rows: (j.rows ?? []) as Prisma.InputJsonValue,
              expenses: (j.exp ?? []) as Prisma.InputJsonValue,
              dayOverrides: (j.hd ?? {}) as Prisma.InputJsonValue,
            },
          });

        // Single-value rules, overriding the defaults with the company's own.
        const sw = (A.scanWin ?? {}) as Json;
        const fund = (A.fund ?? {}) as Json;
        const settings: Record<string, Prisma.InputJsonValue> = {
          scanWindow: { enabled: !!sw.on, inFrom: String(sw.inF ?? "05:00"), inTo: String(sw.inT ?? "11:59"), outFrom: String(sw.outF ?? "12:00"), outTo: String(sw.outT ?? "23:59") },
          payDay: (A.payDay ?? { start: "08:00", end: "17:00" }) as Prisma.InputJsonValue,
          providentFund: { enabled: !!fund.on, start: String(fund.start ?? ""), stepUp: String(fund.step ?? ""), rate1: num(fund.r1), rate2: num(fund.r2) },
          weeklyOff: (A.wkoff ?? [0]) as Prisma.InputJsonValue,
          "legacy.dismissedAlerts": (A.alOff ?? []) as Prisma.InputJsonValue,
          "legacy.flags": { holInit2569: A.holInit2569 ?? null, jobsInit: A.jobsInit ?? null, qrGenOff: A.qrGenOff ?? null, dn: A.dn ?? null } as Prisma.InputJsonValue,
        };
        for (const [key, value] of Object.entries(settings)) await tx.hrSetting.upsert({ where: { key }, update: { value }, create: { key, value } });

        // Document counters continue after the highest number already used.
        const year = new Date().getUTCFullYear();
        const maxSeq = (nos: string[], re: RegExp) => Math.max(0, ...nos.map((n) => Number(n.match(re)?.[1] ?? 0)));
        const seqs: { docType: string; prefix: string; pattern: string; last: number }[] = [
          { docType: "EMP", prefix: "EMP", pattern: "{PREFIX}{SEQ:3}", last: maxSeq(emps.map((e) => e.code), /^EMP(\d+)$/) },
          { docType: "HR", prefix: "HR", pattern: "{PREFIX}-{BBBB}-{SEQ:4}", last: maxSeq(dh.map((d) => String(d.no)), new RegExp(`^HR-${year + 543}-(\\d+)$`)) },
          { docType: "WRN", prefix: "WRN", pattern: "{PREFIX}-{YYYY}-{SEQ:4}", last: maxSeq(warns.map((w) => String(w.no)), new RegExp(`^WRN-${year}-(\\d+)$`)) },
        ];
        for (const s of seqs)
          await tx.documentSequence.upsert({
            where: { docType_year: { docType: s.docType, year } },
            update: { prefix: s.prefix, pattern: s.pattern, lastNumber: s.last },
            create: { docType: s.docType, year, prefix: s.prefix, pattern: s.pattern, lastNumber: s.last },
          });

        // Check every count against the file before committing.
        const counts = {
          departments: [deptNames.length, await tx.department.count()],
          sites: [Object.keys(sites).length, await tx.site.count()],
          zones: [zones.length, await tx.zone.count()],
          users: [U.length, await tx.user.count()],
          employees: [emps.length, await tx.employee.count()],
          qrKeysKept: [emps.length, (await tx.employee.findMany({ select: { legacyId: true, qrKey: true } })).filter((r) => emps.find((e) => e.id === r.legacyId)?.qk === r.qrKey).length],
          legacyPasswords: [U.length, await tx.user.count({ where: { legacyPasswordHash: { not: null } } })],
          attachments: [expectedFiles, await tx.attachment.count()],
          timeLogs: [logs.length, await tx.timeLog.count()],
          leaveRecords: [leaves.length, await tx.leaveRecord.count()],
          holidays: [hols.length, await tx.holiday.count()],
          warningLetters: [warns.length, await tx.warningLetter.count()],
          hrDocuments: [dh.length, await tx.hrDocument.count()],
          orgNodes: [org.length, await tx.orgNode.count()],
          trainingRecords: [trn.length, await tx.trainingRecord.count()],
          siteAssignments: [Object.keys(sched).length, await tx.siteAssignment.count()],
          payrollAdjustments: [Object.keys(pov).length, await tx.payrollAdjustment.count()],
          wageSheets: [Object.keys(wsh).length, await tx.wageSheet.count()],
          monthArchives: [Object.keys(arch).length, await tx.monthArchive.count()],
          jobWageSheets: [jobs.length, await tx.jobWageSheet.count()],
        } as Record<string, [number, number]>;
        const mismatched = Object.entries(counts).filter(([, [want, got]]) => want !== got);
        if (mismatched.length) throw new Error(`จำนวนไม่ตรง: ${mismatched.map(([k, [w, g]]) => `${k} ไฟล์ ${w} / นำเข้า ${g}`).join(", ")}`);

        await tx.auditLog.create({
          data: { action: "IMPORT", module: "import", actorName: "scripts/import-legacy.ts", note: `นำเข้าข้อมูลจากระบบ HR เดิม (${path.basename(file)})`, newValue: Object.fromEntries(Object.entries(counts).map(([k, [, g]]) => [k, g])) },
        });
        if (dryRun) throw new DryRunDone({ counts, notes });
        return { counts, notes };
      },
      { timeout: 300_000, maxWait: 30_000 },
    ).catch(async (e) => {
      for (const k of written) await deleteStoredFile(k);
      if (e instanceof DryRunDone) return e.report;
      throw e;
    });

    if (opts.reportFile !== false) {
      const at = new Date().toISOString().replace(/[-:]/g, "").slice(0, 15);
      const out = path.join(path.dirname(path.resolve(file)), `import-report-${at}.json`);
      writeFileSync(out, JSON.stringify({ dryRun, at: new Date().toISOString(), ...report }, null, 2));
      console.log(`รายงาน: ${out}`);
    }
    return report;
  } finally {
    await prisma.$disconnect();
  }
}

class DryRunDone extends Error {
  constructor(public report: ImportReport) {
    super("dry run");
  }
}

async function cli() {
  const args = process.argv.slice(2);
  const file = args.find((a) => !a.startsWith("--"));
  if (!file) throw new Error("Usage: npx tsx scripts/import-legacy.ts <path to hr-data.json> [--dry-run]");
  const dryRun = args.includes("--dry-run");
  const report = await importLegacy(file, { dryRun });
  console.log(dryRun ? "\nทดลองนำเข้า (dry run) — ไม่ได้บันทึกอะไรลงฐานข้อมูล\n" : "\nนำเข้าเรียบร้อย\n");
  console.log("รายการ".padEnd(22), "ในไฟล์".padStart(8), "นำเข้า".padStart(8));
  for (const [k, [want, got]] of Object.entries(report.counts)) console.log(k.padEnd(22), String(want).padStart(8), String(got).padStart(8), want === got ? "✓" : "✗");
  if (report.notes.length) console.log("\nหมายเหตุ:\n" + report.notes.map((n) => `- ${n}`).join("\n"));
}

if (typeof require !== "undefined" && require.main === module) {
  cli().catch((e) => {
    console.error(`\nนำเข้าไม่สำเร็จ — ไม่ได้บันทึกอะไรลงฐานข้อมูล\n${e instanceof Error ? e.message : String(e)}`);
    process.exit(1);
  });
}
