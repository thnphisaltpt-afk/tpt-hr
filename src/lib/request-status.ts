import type { Tone } from "./status-labels";

/** Leave / OT request status, with its colour (always shown with the word, never colour alone). */
export const REQUEST_STATUS: Record<string, { label: string; tone: Tone }> = {
  PENDING: { label: "รออนุมัติ", tone: "warning" },
  APPROVED: { label: "อนุมัติแล้ว", tone: "success" },
  REJECTED: { label: "ไม่อนุมัติ", tone: "danger" },
  CANCELLED: { label: "ยกเลิก", tone: "neutral" },
};

/** "YYYY-MM" options: this month back a year, Thai month names and Buddhist years. */
export function monthOptions(today: string, back = 12) {
  const THAI = ["มกราคม", "กุมภาพันธ์", "มีนาคม", "เมษายน", "พฤษภาคม", "มิถุนายน", "กรกฎาคม", "สิงหาคม", "กันยายน", "ตุลาคม", "พฤศจิกายน", "ธันวาคม"];
  const y = Number(today.slice(0, 4));
  const m = Number(today.slice(5, 7));
  return Array.from({ length: back + 2 }, (_, i) => {
    const d = new Date(Date.UTC(y, m - i, 1)); // starts next month (leave is often booked ahead)
    return { value: d.toISOString().slice(0, 7), label: `${THAI[d.getUTCMonth()]} ${d.getUTCFullYear() + 543}` };
  });
}
