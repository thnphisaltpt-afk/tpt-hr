import { mkdtempSync, rmSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { prisma } from "@/lib/db";
import { getAttachmentForRead, uploadAttachment } from "@/services/attachment";
import { upgradeBackup, type BackupFile } from "@/services/backup";
import { approvePurchaseOrder, createPurchaseOrder, markPurchaseOrderOrdered, receiveGoods, updateReceiptInvoices } from "@/services/purchasing";
import { actors, makeMaterial, resetDb } from "./helpers";

const tmp = mkdtempSync(path.join(os.tmpdir(), "em-receipt-docs-"));
process.env.UPLOAD_DIR = tmp;
afterAll(() => rmSync(tmp, { recursive: true, force: true }));

let a: Awaited<ReturnType<typeof actors>>;
beforeEach(async () => {
  await resetDb();
  a = await actors();
});

const PNG = Buffer.from("89504e470d0a1a0a0000000d4948445200000001000000010806000000", "hex");
const PDF = Buffer.from("%PDF-1.4\n%test\n", "latin1");

async function received(invoiceNos: string[]) {
  const m = await makeMaterial();
  const supplier = await prisma.supplier.findFirstOrThrow();
  const po = await createPurchaseOrder(a.purchasing, { supplierId: supplier.id, orderDate: new Date(), submit: true, items: [{ materialId: m.id, description: "ถุงมือ", orderedQty: 10, unitName: (await prisma.unit.findFirstOrThrow()).name, unitPrice: 5 }] });
  await approvePurchaseOrder(a.manager, po.id);
  await markPurchaseOrderOrdered(a.purchasing, po.id);
  const r = await receiveGoods(a.warehouse, po.id, { invoiceNos, lines: [{ poItemId: po.items[0].id, qty: 10 }] });
  return r.goodsReceipt;
}

describe("goods receipt: several delivery notes / tax invoices and bill photos", () => {
  it("stores several invoice numbers per receipt, dropping blanks and duplicates", async () => {
    const gr = await received(["IV-001", " IV-002 ", "", "IV-001", "DN-77"]);
    expect(gr.invoiceNos).toEqual(["IV-001", "IV-002", "DN-77"]);
  });

  it("numbers can be corrected later by the receiving side only, and the change is audited", async () => {
    const gr = await received(["IV-001"]);
    await expect(updateReceiptInvoices(a.employee, gr.id, { invoiceNos: ["X"] })).rejects.toMatchObject({ code: "FORBIDDEN" });
    const after = await updateReceiptInvoices(a.warehouse, gr.id, { invoiceNos: ["IV-001", "IV-009"] });
    expect(after.invoiceNos).toEqual(["IV-001", "IV-009"]);
    const log = await prisma.auditLog.findFirstOrThrow({ where: { action: "UPDATE", refDocNo: gr.docNo } });
    expect(log.oldValue).toEqual({ invoiceNos: ["IV-001"] });
  });

  it("bill photos and PDF scans attach to the receipt; only receivers add them, PO readers can view them", async () => {
    const gr = await received([]);
    const photo = await uploadAttachment(a.warehouse, { module: "goods_receipt", refId: gr.id, kind: "invoice" }, { name: "bill.png", bytes: PNG });
    const scan = await uploadAttachment(a.purchasing, { module: "goods_receipt", refId: gr.id, kind: "invoice" }, { name: "tax-invoice.pdf", bytes: PDF });
    expect([photo.mimeType, scan.mimeType]).toEqual(["image/png", "application/pdf"]);

    await expect(uploadAttachment(a.employee, { module: "goods_receipt", refId: gr.id, kind: "invoice" }, { name: "x.png", bytes: PNG })).rejects.toMatchObject({ code: "FORBIDDEN" });
    await expect(uploadAttachment(a.warehouse, { module: "goods_receipt", refId: "no-such-receipt", kind: "invoice" }, { name: "x.png", bytes: PNG })).rejects.toMatchObject({ code: "NOT_FOUND" });

    expect((await getAttachmentForRead(a.auditor, photo.id)).id).toBe(photo.id); // auditors read POs
    await expect(getAttachmentForRead(a.employee, photo.id)).rejects.toMatchObject({ code: "FORBIDDEN" });
  });

  it("a backup made before this change (single supplier_invoice_no) is upgraded on restore", () => {
    const old = {
      tables: {
        goods_receipts: {
          columns: [{ name: "id", type: "text" }, { name: "supplier_invoice_no", type: "text" }],
          rows: [{ id: "a", supplier_invoice_no: "IV-9" }, { id: "b", supplier_invoice_no: null }],
        },
      },
    } as unknown as BackupFile;
    upgradeBackup(old);
    expect(old.tables.goods_receipts.columns.map((c) => c.name)).toEqual(["id", "invoice_nos"]);
    expect(old.tables.goods_receipts.rows).toEqual([{ id: "a", invoice_nos: ["IV-9"] }, { id: "b", invoice_nos: [] }]);
  });
});
