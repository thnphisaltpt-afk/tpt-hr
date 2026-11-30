import { existsSync, readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { cellDate, readXlsx, writeXlsx } from "@/lib/xlsx";

describe("xlsx", () => {
  it("round-trips text (Thai, symbols), numbers and blanks", () => {
    const buf = writeXlsx([
      {
        name: "วัสดุ",
        rows: [
          ["รหัส", "ชื่อ", "ขั้นต่ำ"],
          ["MAT-1", "ถุงมือ <ผ้า> & ยาง", 12.5],
          ["MAT-2", "", 0],
          [null, "x"],
        ],
      },
    ]);
    expect(readXlsx(buf)).toEqual([
      ["รหัส", "ชื่อ", "ขั้นต่ำ"],
      ["MAT-1", "ถุงมือ <ผ้า> & ยาง", "12.5"],
      ["MAT-2", "", "0"],
      ["", "x"],
    ]);
  });
  it("rejects a non-Excel file", () => {
    expect(() => readXlsx(Buffer.from("hello"))).toThrow(/Excel/);
  });
  it("reads dates as Excel serials, ISO, and Thai DD/MM/YYYY (พ.ศ.)", () => {
    expect(cellDate("46344")).toBe("2026-11-18");
    expect(cellDate("2026-1-5")).toBe("2026-01-05");
    expect(cellDate("18/11/2569")).toBe("2026-11-18");
    expect(cellDate("31/02/2026")).toBe("INVALID");
    expect(cellDate("")).toBeNull();
  });
  const real =
    "C:/Users/keera/OneDrive/Documents/11_รายการเบิกของเดือนตุลาคม_2569_ใหม่.xlsx";
  it.skipIf(!existsSync(real))("reads a workbook saved by Excel", () => {
    const rows = readXlsx(readFileSync(real));
    expect(rows.length).toBeGreaterThan(1);
    expect(rows.some((r) => r.some((c) => c.trim() !== ""))).toBe(true);
  });
});
