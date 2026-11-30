import { describe, expect, it } from "vitest";
import { REPORTS } from "@/services/reports";

/** v1.52: wide reports print on A4 portrait by stacking secondary columns under a parent column (`under`). */
describe("report print layout", () => {
  it("every stacked column points at a real, unstacked column and never hides a total", () => {
    for (const r of REPORTS) {
      const byHeader = new Map(r.columns.map((c) => [c.header, c]));
      for (const c of r.columns) {
        if (!c.under) continue;
        const parent = byHeader.get(c.under);
        expect(parent, `${r.key}: "${c.header}" is under a missing column "${c.under}"`).toBeDefined();
        expect(parent?.under, `${r.key}: "${c.under}" is itself stacked`).toBeUndefined();
        expect(c.total, `${r.key}: total column "${c.header}" must keep its own column`).toBeFalsy();
      }
    }
  });

  // 11 is the job-cost report: mostly short money columns, which still fits one A4 width at a readable size
  it("leaves at most eleven columns side by side on the page", () => {
    for (const r of REPORTS) {
      const shown = r.columns.filter((c) => !c.under).length;
      expect(shown, `${r.key} prints ${shown} columns`).toBeLessThanOrEqual(11);
    }
  });
});
