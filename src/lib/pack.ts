/**
 * Pack units (หน่วยบรรจุ, v1.37) — pure helpers shared by the server and the forms.
 * Stock is always counted in the material's own unit (the base); a pack holds `factor` base units (1 โหล = 12 คู่).
 */
export interface Pack {
  name: string;
  factor: number;
}

/** Common packs offered when setting up a material (sizes that differ per product are typed in). */
export const STANDARD_PACKS: Pack[] = [
  { name: "โหล", factor: 12 },
  { name: "กุรุส", factor: 144 },
  { name: "รีม", factor: 500 },
];

const round3 = (n: number) => Math.round((n + Number.EPSILON) * 1000) / 1000;
const num = (n: number) => n.toLocaleString("th-TH", { maximumFractionDigits: 3 });

/** "≈ 5 โหล 5 คู่" for 65 คู่ with a โหล of 12; empty when no pack fits or there are no packs. */
export function packBreakdown(qty: number, base: string, packs: Pack[]) {
  const best = [...packs].filter((p) => p.factor > 1 && qty >= p.factor).sort((a, b) => b.factor - a.factor)[0];
  if (!best) return "";
  const whole = Math.floor(round3(qty / best.factor));
  const rest = round3(qty - whole * best.factor);
  return `≈ ${num(whole)} ${best.name}${rest > 0 ? ` ${num(rest)} ${base}` : ""}`;
}

/** Quantity in the base unit for `qty` of `unit` (the base itself, or one of the packs); null if the unit is unknown. */
export function toBase(qty: number, unit: string, base: string, packs: Pack[]) {
  if (!unit || unit === base) return round3(qty);
  const p = packs.find((x) => x.name === unit);
  return p ? round3(qty * p.factor) : null;
}

/**
 * A count typed in packs and units: "3 กล่อง 7" or "3 กล่อง 7 คู่" or "2 โหล" or just "40".
 * Returns the total in the base unit, or null when it cannot be read.
 */
export function parsePackQty(text: string, base: string, packs: Pack[]): number | null {
  const s = text.trim().replace(/,/g, "");
  if (!s) return null;
  if (/^\d+(\.\d+)?$/.test(s)) return round3(Number(s));
  const re = /(\d+(?:\.\d+)?)\s*([^\d\s]*)/g;
  let total = 0;
  let any = false;
  let m: RegExpExecArray | null;
  while ((m = re.exec(s))) {
    const q = Number(m[1]);
    const unit = m[2] || base;
    const b = toBase(q, unit, base, packs);
    if (b == null) return null;
    total += b;
    any = true;
  }
  return any ? round3(total) : null;
}
