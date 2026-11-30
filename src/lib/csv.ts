/**
 * CSV for Excel (SRS 13.3): UTF-8 with BOM so Thai text opens correctly, CRLF line endings,
 * RFC 4180 quoting. Cells starting with = + - @ are prefixed with ' so a spreadsheet never
 * runs them as formulas (CSV injection) — except plain negative numbers.
 */
export type CsvCell = string | number | null | undefined;

const BOM = "﻿";

function cell(v: CsvCell): string {
  if (v == null) return "";
  if (typeof v === "number") return Number.isFinite(v) ? String(v) : "";
  let s = String(v);
  if (/^[=+\-@\t\r]/.test(s) && !/^-\d+(\.\d+)?$/.test(s)) s = `'${s}`;
  return /[",\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

export function toCsv(headers: string[], rows: CsvCell[][]): string {
  return BOM + [headers, ...rows].map((r) => r.map(cell).join(",")).join("\r\n") + "\r\n";
}

export function csvResponse(filename: string, body: string): Response {
  return new Response(body, {
    headers: {
      "content-type": "text/csv; charset=utf-8",
      "content-disposition": `attachment; filename="${filename.replace(/[^\w.-]/g, "_")}"; filename*=UTF-8''${encodeURIComponent(filename)}`,
      "cache-control": "no-store",
    },
  });
}
