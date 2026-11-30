/** Warning-letter rules from the old app (wAuto / addWarn). */
export const WARNING_TYPES = ["มาสาย/ขาดงานบ่อย", "ฝ่าฝืนระเบียบข้อบังคับบริษัท", "บกพร่องต่อหน้าที่/ละทิ้งหน้าที่", "ประพฤติผิดวินัยร้ายแรง"] as const;
export const WARNING_LEVELS: Record<number, string> = { 1: "ตักเตือนด้วยวาจา", 2: "ตักเตือนเป็นลายลักษณ์อักษร", 3: "พักงาน" };
/** Late this many times in a month suggests a warning. */
export const LATE_LIMIT = 3;

/** Next level: one more than the letters in the past year (a letter is valid one year, ม.119(4)), at most 3. */
export const suggestedLevel = (lettersInPastYear: number) => Math.min(lettersInPastYear + 1, 3);
export const levelText = (level: number, suspendDays?: number | null) =>
  `ครั้งที่ ${level} – ${WARNING_LEVELS[level] ?? ""}${level === 3 && suspendDays ? ` ${suspendDays} วัน` : ""}`;

/** Suspension: n days from the start; back at work the day after. */
export function suspension(start: string, days: number) {
  const d = new Date(`${start}T00:00:00Z`);
  const add = (n: number) => { const x = new Date(d); x.setUTCDate(x.getUTCDate() + n); return x.toISOString().slice(0, 10); };
  return { from: start, to: add(days - 1), back: add(days) };
}

export const WARNING_STATUS: Record<string, { label: string; tone: "warning" | "success" | "danger" | "neutral" }> = {
  ISSUED: { label: "รอรับทราบ", tone: "warning" },
  ACKNOWLEDGED: { label: "รับทราบแล้ว", tone: "success" },
  REFUSED: { label: "ปฏิเสธลงชื่อ (มีพยาน)", tone: "danger" },
  CANCELLED: { label: "ยกเลิก", tone: "neutral" },
};
