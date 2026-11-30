/**
 * Time-and-attendance rules, ported one to one from the old HR app (index.html v78) so the new system gives the same
 * status, hours and work units for the same clock times. Pure functions: no database, no clock.
 *
 * Times are "HH:MM" Asia/Bangkok wall-clock strings; comparing them as strings is comparing them in time.
 */

export interface SiteRules {
  /** Work starts ("08:00"). */
  startTime: string;
  /** Clock-out from this time is a full day, not "ออกก่อน" ("16:45"). */
  endTime: string;
  /** Minutes after start that still count as on time (15). */
  graceMinutes: number;
}

export interface ScanWindow {
  enabled: boolean;
  inFrom: string;
  inTo: string;
  outFrom: string;
  outTo: string;
}

export const NIGHT_SHIFT = "กะกลางคืน";
/** Reasons the clock-in box offers for leaving during the day / half-day leave / night shift. */
export const DAY_REASONS = ["ลาครึ่งวันเช้า", "ลาครึ่งวันบ่าย", "ออกไปธุระระหว่างวัน", "ไปทำงานนอกสถานที่", NIGHT_SHIFT] as const;

export const isTime = (t: unknown): t is string => typeof t === "string" && /^([01]\d|2[0-3]):[0-5]\d$/.test(t);
export const toMin = (t: string) => Number(t.slice(0, 2)) * 60 + Number(t.slice(3, 5));
/** "08:00" + 15 → "08:15" (the old app's hm()). */
export function addMinutes(t: string, m: number) {
  const x = toMin(t) + m;
  return `${String(Math.floor(x / 60)).padStart(2, "0")}:${String(x % 60).padStart(2, "0")}`;
}

/** Night shift: chosen as the reason, or "กะกลางคืน"/"กะดึก" written in the note. */
export const isNight = (reason?: string | null, note?: string | null) => reason === NIGHT_SHIFT || /กะ\s*(กลางคืน|ดึก)/.test(note ?? "");

/**
 * Status of one clock entry (old lgStat + exStat): late after start + grace, early before the site's end time;
 * a night shift is never late/early; a late/early entry with a reason becomes ลาครึ่งวัน (half-day leave) or มีเหตุ.
 */
export function clockStatus(kind: "IN" | "OUT", time: string, site: SiteRules, reason?: string | null, note?: string | null) {
  const base = kind === "IN" ? (time > addMinutes(site.startTime, site.graceMinutes) ? "มาสาย" : "ปกติ") : time < site.endTime ? "ออกก่อน" : "ปกติ";
  if (isNight(reason, note)) return "ปกติ";
  if (base === "ปกติ" || !reason) return base;
  return reason.startsWith("ลาครึ่ง") ? "ลาครึ่งวัน" : "มีเหตุ";
}

/** Which way a scan at this time goes under the scan windows: IN, OUT, NONE (outside both), or null (windows off). */
export function scanDirection(time: string, w: ScanWindow | null | undefined): "IN" | "OUT" | "NONE" | null {
  if (!w || !w.enabled) return null;
  if (time >= w.inFrom && time <= w.inTo) return "IN";
  if (time >= w.outFrom && time <= w.outTo) return "OUT";
  return "NONE";
}

/** Hours between two times with the 12:00–13:00 lunch break taken out (old wkHrs). */
export function hoursBetween(inTime: string, outTime: string) {
  const a = toMin(inTime);
  const b = toMin(outTime);
  if (b <= a) return 0;
  return (b - a - Math.max(0, Math.min(b, 780) - Math.max(a, 720))) / 60;
}

/** Night shift hours run past midnight and have no lunch break (old nightHrs). */
export function nightHours(inTime: string, outTime: string) {
  let b = toMin(outTime);
  const a = toMin(inTime);
  if (b <= a) b += 1440;
  return (b - a) / 60;
}

/** The time a full day ends for pay: the later of the site's end and the pay-day end ("17:00") (old wkEnd). */
export const dayEnd = (site: SiteRules, payDayEnd = "17:00") => (payDayEnd > site.endTime ? payDayEnd : site.endTime);

/**
 * Hours worked on one day (old dayHrs/wkHrsN):
 *  - clock-in up to start + grace counts from the start ("08:15 → 08:00");
 *  - clock-out from the site's end time counts to the end of the pay day ("16:50 → 17:00");
 *  - a past day with no clock-out counts to the end of the day (or 12:00 for afternoon half-day leave);
 *  - today without a clock-out has no hours yet (null);
 *  - a night shift counts real hours across midnight, 8 when the clock-out is missing.
 */
export function dayHours(opts: {
  site: SiteRules;
  payDayEnd?: string;
  inTime: string;
  outTime?: string | null;
  isPast: boolean;
  reason?: string | null;
  note?: string | null;
}) {
  const { site, inTime, outTime } = opts;
  if (isNight(opts.reason, opts.note)) return outTime ? nightHours(inTime, outTime) : opts.isPast ? 8 : null;
  const end = dayEnd(site, opts.payDayEnd);
  const from = inTime <= addMinutes(site.startTime, site.graceMinutes) ? site.startTime : inTime;
  if (outTime) return hoursBetween(from, outTime >= site.endTime ? end : outTime);
  if (!opts.isPast) return null;
  return hoursBetween(from, opts.reason === "ลาครึ่งวันบ่าย" ? "12:00" : end);
}

/**
 * Work units (แรง) for a day's hours (old rgOf): 8 hours = 1 on a work day; on a day off or holiday 8 hours = 3,
 * shown as 1 regular-equivalent plus 2 extra (`extra`). Units typed by hand override this elsewhere.
 */
export function workUnits(hours: number, isWorkday: boolean) {
  const u = Math.min(hours, 8) / 8;
  return isWorkday ? { regular: u, extra: 0 } : { regular: 0, extra: u * 2 };
}

/** Distance in metres between two GPS points (haversine, as the old app). */
export function distanceM(lat1: number, lng1: number, lat2: number, lng2: number) {
  const R = 6371000;
  const t = (x: number) => (x * Math.PI) / 180;
  const h = Math.sin(t(lat2 - lat1) / 2) ** 2 + Math.cos(t(lat1)) * Math.cos(t(lat2)) * Math.sin(t(lng2 - lng1) / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(h));
}

/** The QR printed on every badge: "HRQR|<employee code>|<qr key>". Same text as the old app, so old badges scan. */
export const badgePayload = (code: string, qrKey: string) => `HRQR|${code}|${qrKey}`;
export function parseBadge(raw: string): { code: string; key: string } | null {
  const p = String(raw ?? "").trim().split("|");
  if (p[0] !== "HRQR" || p.length < 3 || !p[1] || !p[2]) return null;
  return { code: p[1], key: p[2] };
}

/** The letter for a name's round avatar: title and leading vowels (เ แ โ ใ ไ) skipped, so "นายใหม่" → "ม". */
export const nameInitial = (name: string) => name.replace(/^(นาย|นางสาว|นาง|น\.ส\.)\s*/, "").replace(/^[เแโใไ]+/, "").charAt(0) || "?";
