import { beforeAll, describe, expect, it } from "vitest";
import { prisma } from "@/lib/db";
import { formatDocNo, nextDocNo } from "@/lib/docnumber";
import { postStockMovement, stockStatus } from "@/services/stock";
import { actor, ledger, makeMaterial, onHand, resetDb } from "./helpers";

beforeAll(resetDb);

describe("stock status (SRS 6.5)", () => {
  it("classifies balances against the minimum", () => {
    expect(stockStatus(0, 10)).toBe("OUT_OF_STOCK");
    expect(stockStatus(5, 10)).toBe("BELOW_MIN");
    expect(stockStatus(10, 10)).toBe("AT_MIN");
    expect(stockStatus(11, 10)).toBe("NORMAL");
  });
});

describe("postStockMovement", () => {
  it("writes before/change/after into the ledger", async () => {
    const admin = await actor("admin");
    const m = await makeMaterial({ onHand: 10 });
    await prisma.$transaction((tx) =>
      postStockMovement(tx, { materialId: m.id, type: "ISSUE", qtyChange: -3, refModule: "manual", refId: m.id, refDocNo: "X", performedById: admin.id }),
    );
    expect(await onHand(m.id)).toBe("7");
    const rows = await ledger(m.id);
    expect(rows.map((r) => [r.qtyBefore.toString(), r.qtyChange.toString(), r.qtyAfter.toString()])).toEqual([
      ["0", "10", "10"],
      ["10", "-3", "7"],
    ]);
  });

  it("refuses to go negative and leaves balance and ledger untouched", async () => {
    const admin = await actor("admin");
    const m = await makeMaterial({ onHand: 2 });
    await expect(
      prisma.$transaction((tx) =>
        postStockMovement(tx, { materialId: m.id, type: "ISSUE", qtyChange: -5, refModule: "manual", refId: m.id, refDocNo: "X", performedById: admin.id }),
      ),
    ).rejects.toMatchObject({ code: "INSUFFICIENT_STOCK" });
    expect(await onHand(m.id)).toBe("2");
    expect(await ledger(m.id)).toHaveLength(1);
  });

  it("database CHECK blocks a negative balance even outside the service", async () => {
    const m = await makeMaterial();
    await expect(prisma.material.update({ where: { id: m.id }, data: { quantityOnHand: -1 } })).rejects.toThrow();
  });

  it("ledger and audit log are append-only at the database level", async () => {
    const m = await makeMaterial({ onHand: 1 });
    const [row] = await ledger(m.id);
    await expect(prisma.stockTransaction.update({ where: { id: row.id }, data: { note: "แก้" } })).rejects.toThrow(/append-only/);
    await expect(prisma.stockTransaction.delete({ where: { id: row.id } })).rejects.toThrow(/append-only/);
  });
});

describe("database encoding", () => {
  it("stores text outside the Thai code page (symbols, other scripts, emoji)", async () => {
    const text = "ไทย → ✓ 日本製 Ünïcødé 🔧";
    const m = await makeMaterial();
    await prisma.material.update({ where: { id: m.id }, data: { note: text } });
    expect((await prisma.material.findUniqueOrThrow({ where: { id: m.id } })).note).toBe(text);
  });
});

describe("document numbers (SRS 17.3)", () => {
  it("formats configurable patterns", () => {
    expect(formatDocNo("{PREFIX}-{YYYY}-{SEQ:4}", "PO", 2026, 3, 7)).toBe("PO-2026-0007");
    expect(formatDocNo("{PREFIX}{YY}{MM}-{SEQ:5}", "REQ", 2026, 3, 42)).toBe("REQ2603-00042");
  });

  it("never hands out duplicates under 40 concurrent transactions", async () => {
    const nos = await Promise.all(
      Array.from({ length: 40 }, () => prisma.$transaction((tx) => nextDocNo(tx, "REP"), { maxWait: 20_000, timeout: 20_000 })),
    );
    expect(new Set(nos).size).toBe(40);
    expect(nos.every((n) => /^REP-\d{4}-\d{4}$/.test(n))).toBe(true);
  });

  it("uses a changed prefix/pattern for subsequent numbers", async () => {
    await prisma.$transaction((tx) => nextDocNo(tx, "BOR"));
    await prisma.documentSequence.updateMany({ where: { docType: "BOR" }, data: { prefix: "LN", pattern: "{PREFIX}/{YYYY}/{SEQ:3}" } });
    const n = await prisma.$transaction((tx) => nextDocNo(tx, "BOR"));
    expect(n).toMatch(/^LN\/\d{4}\/002$/);
  });
});
