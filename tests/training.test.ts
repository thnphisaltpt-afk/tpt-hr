import { beforeEach, describe, expect, it } from "vitest";
import { certStatus, supersededIds } from "@/lib/training";
import { certificatesNeedingAttention, createTraining, listTraining } from "@/services/training";
import { actors, makeEmployee, resetDb } from "./helpers";

describe("training & certificates", () => {
  it("status: expired, within 60 days, fine, or no expiry (old trnSt)", () => {
    expect(certStatus(null, "2026-11-30")).toBe("none");
    expect(certStatus("2026-11-29", "2026-11-30")).toBe("expired");
    expect(certStatus("2027-01-29", "2026-11-30")).toBe("soon");
    expect(certStatus("2027-01-30", "2026-11-30")).toBe("ok");
  });
  it("a renewed certificate replaces the older one of the same course", () => {
    const old = supersededIds([
      { id: "a", employeeId: "e", course: "รถยก", date: "2024-01-01" },
      { id: "b", employeeId: "e", course: "รถยก", date: "2026-01-01" },
      { id: "c", employeeId: "f", course: "รถยก", date: "2024-01-01" },
    ]);
    expect([...old]).toEqual(["a"]);
  });

  describe("with the database", () => {
    let a: Awaited<ReturnType<typeof actors>>;
    beforeEach(async () => {
      await resetDb();
      a = await actors();
    });
    it("one course for several people; alerts skip renewed certificates", async () => {
      const [e1, e2] = [await makeEmployee(), await makeEmployee()];
      await createTraining(a.hr, { employeeIds: [e1.id, e2.id], course: "ผู้ขับรถยก", date: "2024-01-10", expiryDate: "2026-01-10" });
      await createTraining(a.hr, { employeeIds: [e1.id], course: "ผู้ขับรถยก", date: "2026-01-05", expiryDate: "2028-01-05" });
      expect((await listTraining(a.hr)).length).toBe(3);
      const due = await certificatesNeedingAttention(new Date("2026-11-30T03:00:00Z"));
      expect(due.map((d) => d.employeeId)).toEqual([e2.id]);
      await expect(createTraining(a.hr, { employeeIds: [e1.id], course: "x", date: "2026-01-05", expiryDate: "2025-01-01" })).rejects.toThrow("หลังวันที่อบรม");
      await expect(createTraining(a.employee, { employeeIds: [e1.id], course: "x", date: "2026-01-05" })).rejects.toThrow();
    });
  });
});
