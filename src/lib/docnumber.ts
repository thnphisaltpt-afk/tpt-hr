import type { Tx } from "./db";
import { tzParts } from "./time";

/** Document types and their default prefixes. Prefix and pattern are editable per type in settings. */
export const DOC_TYPES = {
  EMP: "EMP", // employee code
  OT: "OT", // OT request
  LV: "LV", // leave record
  ADV: "ADV", // salary advance
  WRN: "WRN", // warning letter
  HR: "HR", // HR form issued
} as const;
export type DocType = keyof typeof DOC_TYPES;

/** Default per type: employee codes are EMP001…, HR forms use the Buddhist year as the company always has. */
export const DEFAULT_PATTERNS: Partial<Record<DocType, string>> = { EMP: "{PREFIX}{SEQ:3}", HR: "{PREFIX}-{BBBB}-{SEQ:4}" };

export const DEFAULT_PATTERN = "{PREFIX}-{YYYY}-{SEQ:4}";

export function formatDocNo(pattern: string, prefix: string, year: number, month: number, seq: number): string {
  return pattern
    .replaceAll("{PREFIX}", prefix)
    .replaceAll("{BBBB}", String(year + 543))
    .replaceAll("{YYYY}", String(year))
    .replaceAll("{YY}", String(year).slice(-2))
    .replaceAll("{MM}", String(month).padStart(2, "0"))
    .replace(/\{SEQ(?::(\d+))?\}/g, (_, width) => String(seq).padStart(Number(width ?? 4), "0"));
}

/**
 * Allocate the next number atomically. INSERT … ON CONFLICT DO UPDATE takes a row lock that is held
 * until the surrounding transaction ends, so concurrent users can never receive the same number,
 * and a rolled-back transaction gives its number back.
 * A new year inherits prefix/pattern from the most recent year of that type.
 */
export async function nextDocNo(tx: Tx, docType: DocType, at: Date = new Date()): Promise<string> {
  const { year, month } = tzParts(at);
  const rows = await tx.$queryRaw<{ prefix: string; pattern: string; last_number: number }[]>`
    INSERT INTO document_sequences (doc_type, year, prefix, pattern, last_number)
    VALUES (
      ${docType}, ${year},
      COALESCE((SELECT prefix FROM document_sequences WHERE doc_type = ${docType} ORDER BY year DESC LIMIT 1), ${DOC_TYPES[docType]}),
      COALESCE((SELECT pattern FROM document_sequences WHERE doc_type = ${docType} ORDER BY year DESC LIMIT 1), ${DEFAULT_PATTERNS[docType] ?? DEFAULT_PATTERN}),
      1
    )
    ON CONFLICT (doc_type, year) DO UPDATE SET last_number = document_sequences.last_number + 1
    RETURNING prefix, pattern, last_number`;
  const r = rows[0];
  return formatDocNo(r.pattern, r.prefix, year, month, r.last_number);
}

/**
 * For codes that users may also type by hand (employee codes): take the next number,
 * skipping any value already used. Safe under concurrency because the sequence row stays locked
 * until the caller's transaction commits.
 */
export async function nextFreeCode(tx: Tx, docType: DocType, isTaken: (code: string) => Promise<boolean>): Promise<string> {
  for (let i = 0; i < 1000; i++) {
    const code = await nextDocNo(tx, docType);
    if (!(await isTaken(code))) return code;
  }
  throw new Error(`No free ${docType} code after 1000 attempts`);
}
