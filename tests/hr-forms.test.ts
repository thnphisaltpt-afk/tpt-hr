import { beforeEach, describe, expect, it } from "vitest";
import { FORMS, renderForm, severanceDays, type Block, type Seg } from "@/lib/hr-forms";
import { createHrDocument, getHrDocument } from "@/services/hr-forms";
import { actors, makeEmployee, resetDb } from "./helpers";

const text = (segs: Seg[]) => segs.map((s) => (typeof s === "string" ? s : s.blank === "short" ? "_" : "____")).join("");
const all = (b: Block[]) => b.map((x) => ("segs" in x ? ("num" in x ? `${x.num} ` : "") + text(x.segs) : "")).join("\n");

describe("HR forms", () => {
  it("has the 36 templates of the old app in 6 groups", () => {
    expect(FORMS).toHaveLength(36);
    expect(new Set(FORMS.map((f) => f.category)).size).toBe(6);
  });
  it("fills values; what is missing becomes a blank to write by hand; values are text, never markup", () => {
    const offer = FORMS.find((f) => f.title === "หนังสือเสนอจ้างงาน")!;
    const r = renderForm(offer, { dForm: String(offer.index), dName: "<b>นาย ก</b>", dPos: "ช่างเชื่อม", dPay: "15000", dDate: "2026-11-30", x_start: "2026-12-01" }, "บริษัท ตัวอย่าง จำกัด", null);
    const t = all(r.blocks);
    expect(t).toContain("<b>นาย ก</b>"); // shown literally by React, not parsed
    expect(t).toContain("1 ธันวาคม 2569");
    expect(t).toContain("15,000.00");
    expect(r.blocks.some((b) => "segs" in b && b.segs.some((s) => typeof s !== "string"))).toBe(true);
  });
  it("severance by length of service (ม.118)", () => {
    expect(severanceDays(100)).toBe(0);
    expect(severanceDays(200)).toBe(30);
    expect(severanceDays(400)).toBe(90);
    expect(severanceDays(3000)).toBe(240);
    expect(severanceDays(8000)).toBe(400);
  });
  it("employment contract: 10 clauses (fixed term swaps probation for its period), employer and employee signatures", () => {
    const r = renderForm(FORMS[5], { dForm: "5", dName: "นาย ก", dDate: "2026-11-30", x_boss: "นาย ข" }, "บริษัท ตัวอย่าง จำกัด", { payType: "DAILY", positionAllowance: 2000, allowance: 0, diligence: 0, birthDate: null, nationalId: null, address: null });
    expect(r.blocks.filter((b) => b.kind === "clause")).toHaveLength(10);
    expect(all(renderForm(FORMS[6], { dForm: "6", dName: "นาย ก" }, "บริษัท", null).blocks)).toContain("สัญญานี้มีกำหนดระยะเวลาตั้งแต่วันที่");
    expect(all(r.blocks)).toContain("ค่าตำแหน่ง 2,000.00 บาทต่อเดือน");
    expect(r.signature).toEqual({ kind: "contract", boss: "นาย ข", employee: "นาย ก" });
  });

  describe("saved documents", () => {
    let a: Awaited<ReturnType<typeof actors>>;
    beforeEach(async () => {
      await resetDb();
      a = await actors();
    });
    it("numbered by Buddhist year, re-open the same, only HR may issue", async () => {
      const e = await makeEmployee();
      const r = await createHrDocument(a.hr, { form: 32, employeeId: e.id, name: e.fullName, pos: "ช่าง", date: "2026-11-30", extra: { end: "", nope: "x" } });
      expect(r.docNo).toBe("HR-2569-0001");
      const d = await getHrDocument(a.hr, r.id);
      expect(d.form.title).toBe("หนังสือรับรองการทำงาน");
      expect(all(d.rendered.blocks)).toContain("จนถึงปัจจุบัน");
      expect((d.snapshot as unknown as Record<string, unknown>).x_nope).toBeUndefined();
      await expect(createHrDocument(a.employee, { form: 32, name: "x", date: "2026-11-30" })).rejects.toThrow();
      await expect(createHrDocument(a.hr, { form: 14, name: "x", date: "2026-11-30" })).rejects.toThrow("สลิป");
    });
  });
});
