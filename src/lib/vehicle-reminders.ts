import { tzParts } from "@/lib/time";

/**
 * Vehicle reminders: tax (ภาษีประจำปี), compulsory insurance (พ.ร.บ.), voluntary insurance (ประกันภัย) and the next
 * service (เช็กระยะ) by mileage and/or date. Dates are date-only columns (UTC midnight of the Thai calendar day).
 * Pure functions so the notification sync, the vehicle pages and the tests all agree on what is due.
 */
export const DOC_SOON_DAYS = 30;
export const SERVICE_SOON_DAYS = 14;
export const SERVICE_SOON_KM = 1000;

export type ReminderKind = "TAX" | "ACT" | "INSURANCE" | "SERVICE";
export type ReminderState = "overdue" | "soon" | "ok";

export const REMINDER_LABEL: Record<ReminderKind, string> = {
  TAX: "ภาษีรถประจำปี",
  ACT: "พ.ร.บ.",
  INSURANCE: "ประกันภัย",
  SERVICE: "เช็กระยะ",
};

export interface ReminderInput {
  taxDueAt: Date | null;
  actDueAt: Date | null;
  insuranceDueAt: Date | null;
  nextServiceKm: number | null;
  nextServiceAt: Date | null;
}

export interface Reminder {
  kind: ReminderKind;
  state: ReminderState;
  /** The date due (documents, or service by date). */
  dueAt: Date | null;
  /** Days until due; negative = overdue. */
  days: number | null;
  /** Service by mileage: km left (negative = past due), when the current mileage is known. */
  kmLeft: number | null;
  /** Short Thai text, e.g. "หมดอายุอีก 12 วัน" / "เลยกำหนด 3 วัน" / "อีก 640 กม.". */
  text: string;
}

const DAY = 86_400_000;

/** Today in Thailand as a date-only value (UTC midnight), comparable with @db.Date columns. */
export function todayDateOnly(now = new Date()) {
  const p = tzParts(now);
  return new Date(Date.UTC(p.year, p.month - 1, p.day));
}

const daysUntil = (d: Date, today: Date) =>
  Math.round((d.getTime() - today.getTime()) / DAY);

function dateState(days: number, soon: number): ReminderState {
  return days < 0 ? "overdue" : days <= soon ? "soon" : "ok";
}

function dayText(days: number, what: "expire" | "due") {
  if (days < 0)
    return `${what === "expire" ? "หมดอายุแล้ว" : "เลยกำหนด"} ${-days} วัน`;
  if (days === 0) return what === "expire" ? "หมดอายุวันนี้" : "ครบกำหนดวันนี้";
  return `${what === "expire" ? "หมดอายุ" : "ครบกำหนด"}อีก ${days} วัน`;
}

/** Every reminder that has a due date or mileage set, worst first (overdue, then soonest). */
export function vehicleReminders(
  v: ReminderInput,
  mileage: number | null,
  now = new Date(),
): Reminder[] {
  const today = todayDateOnly(now);
  const out: Reminder[] = [];
  for (const [kind, due] of [
    ["TAX", v.taxDueAt],
    ["ACT", v.actDueAt],
    ["INSURANCE", v.insuranceDueAt],
  ] as const) {
    if (!due) continue;
    const days = daysUntil(due, today);
    out.push({
      kind,
      state: dateState(days, DOC_SOON_DAYS),
      dueAt: due,
      days,
      kmLeft: null,
      text: dayText(days, "expire"),
    });
  }
  if (v.nextServiceKm != null || v.nextServiceAt) {
    const kmLeft =
      v.nextServiceKm != null && mileage != null
        ? v.nextServiceKm - mileage
        : null;
    const days = v.nextServiceAt ? daysUntil(v.nextServiceAt, today) : null;
    const byKm: ReminderState =
      kmLeft == null
        ? "ok"
        : kmLeft < 0
          ? "overdue"
          : kmLeft <= SERVICE_SOON_KM
            ? "soon"
            : "ok";
    const byDay: ReminderState =
      days == null ? "ok" : dateState(days, SERVICE_SOON_DAYS);
    const rank = { overdue: 2, soon: 1, ok: 0 } as const;
    const state = rank[byKm] >= rank[byDay] ? byKm : byDay;
    const parts = [
      kmLeft != null
        ? kmLeft < 0
          ? `เลยระยะ ${(-kmLeft).toLocaleString("en-US")} กม.`
          : `อีก ${kmLeft.toLocaleString("en-US")} กม.`
        : v.nextServiceKm != null
          ? `ที่ ${v.nextServiceKm.toLocaleString("en-US")} กม. (ยังไม่มีเลขไมล์)`
          : null,
      days != null ? dayText(days, "due") : null,
    ].filter(Boolean);
    out.push({
      kind: "SERVICE",
      state,
      dueAt: v.nextServiceAt,
      days,
      kmLeft,
      text: parts.join(" · "),
    });
  }
  const rank = { overdue: 0, soon: 1, ok: 2 } as const;
  return out.sort(
    (a, b) =>
      rank[a.state] - rank[b.state] || (a.days ?? 9e9) - (b.days ?? 9e9),
  );
}

/** Latest known odometer reading from trips (out and back) and fuel bills. */
export function latestMileage(readings: (number | null | undefined)[]) {
  const nums = readings.filter((n): n is number => typeof n === "number");
  return nums.length ? Math.max(...nums) : null;
}
