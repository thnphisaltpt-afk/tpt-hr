/** Training & certificate rules from the old app (trnSt / trnLatest). */
export const TRAINING_SOON_DAYS = 60;
export const TRAINING_KINDS = ["อบรมภายใน", "อบรมภายนอก", "ออนไลน์"] as const;
export const COMMON_COURSES = [
  "ความปลอดภัยในการทำงานสำหรับลูกจ้างทั่วไป",
  "เจ้าหน้าที่ความปลอดภัยในการทำงานระดับหัวหน้างาน (จป.หัวหน้างาน)",
  "เจ้าหน้าที่ความปลอดภัยในการทำงานระดับบริหาร (จป.บริหาร)",
  "การดับเพลิงขั้นต้น",
  "การฝึกซ้อมดับเพลิงและอพยพหนีไฟ",
  "การปฐมพยาบาลและช่วยชีวิตขั้นพื้นฐาน (CPR)",
  "ผู้ขับรถยก (โฟล์คลิฟท์)",
  "ความปลอดภัยในการทำงานเกี่ยวกับไฟฟ้า",
  "การทำงานบนที่สูง",
  "การทำงานในที่อับอากาศ",
  "ผู้ควบคุมปั้นจั่น",
  "กฎหมาย PDPA สำหรับพนักงาน",
  "ปฐมนิเทศพนักงานใหม่",
];

export type CertStatus = "none" | "ok" | "soon" | "expired";
export const CERT_STATUS: Record<CertStatus, { label: string; tone: "neutral" | "success" | "warning" | "danger" }> = {
  none: { label: "ไม่มีวันหมดอายุ", tone: "neutral" },
  ok: { label: "ใช้ได้", tone: "success" },
  soon: { label: "ใกล้หมดอายุ", tone: "warning" },
  expired: { label: "หมดอายุ", tone: "danger" },
};

/** today and expiry as YYYY-MM-DD. */
export function certStatus(expiry: string | null, today: string): CertStatus {
  if (!expiry) return "none";
  if (expiry < today) return "expired";
  const soon = new Date(`${today}T00:00:00Z`);
  soon.setUTCDate(soon.getUTCDate() + TRAINING_SOON_DAYS);
  return expiry <= soon.toISOString().slice(0, 10) ? "soon" : "ok";
}

/**
 * Records replaced by a newer one of the same course for the same person (a renewed certificate):
 * they stay in the history but no longer raise expiry alerts.
 */
export function supersededIds(rows: { id: string; employeeId: string; course: string; date: Date | string }[]) {
  const latest = new Map<string, { id: string; at: string }>();
  for (const r of rows) {
    const k = `${r.employeeId}|${r.course.trim()}`;
    const at = typeof r.date === "string" ? r.date : r.date.toISOString();
    const cur = latest.get(k);
    if (!cur || at > cur.at) latest.set(k, { id: r.id, at });
  }
  const keep = new Set([...latest.values()].map((x) => x.id));
  return new Set(rows.filter((r) => !keep.has(r.id)).map((r) => r.id));
}
