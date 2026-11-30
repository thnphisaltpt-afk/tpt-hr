import "dotenv/config";
import { prisma } from "../src/lib/db";
import { loadActor } from "../src/lib/auth/session";
import { approvePurchaseOrder, createPurchaseOrder, markPurchaseOrderOrdered, receiveGoods } from "../src/services/purchasing";
import { approveRequisition, createRequisition, issueRequisition } from "../src/services/requisition";
import { createEquipment } from "../src/services/equipment";
import { addMaintenanceCost, createMaintenanceOrder, transitionMaintenance, updateMaintenanceOrder } from "../src/services/maintenance";

/**
 * Development-only demo activity, created through the real services so every balance has ledger entries.
 * Run after `npm run db:seed`: npm run db:demo
 */
const as = async (username: string) => loadActor((await prisma.user.findUniqueOrThrow({ where: { username } })).id);

async function main() {
  if (process.env.NODE_ENV === "production") throw new Error("dev-demo is for development databases only");
  await stockDemo();
  await equipmentDemo();
}

async function stockDemo() {
  if (await prisma.purchaseOrder.count()) {
    console.log("Stock demo already present — skipped.");
    return;
  }
  const [purchasing, manager, warehouse, employee] = await Promise.all([as("purchasing"), as("manager"), as("warehouse"), as("employee")]);
  const supplier = await prisma.supplier.findFirstOrThrow({ orderBy: { code: "asc" } });
  const [gloves, tape, screws] = await prisma.material.findMany({ orderBy: { code: "asc" }, take: 3 });

  const po = await createPurchaseOrder(purchasing, {
    supplierId: supplier.id,
    orderDate: new Date(),
    submit: true,
    taxAmount: 0,
    shippingCost: 150,
    items: [
      { materialId: gloves.id, description: gloves.name, unitName: "ชิ้น", orderedQty: 200, unitPrice: 15 },
      { materialId: tape.id, description: tape.name, unitName: "ชิ้น", orderedQty: 40, unitPrice: 25 },
      { materialId: screws.id, description: screws.name, unitName: "กล่อง", orderedQty: 20, unitPrice: 120 },
    ],
  });
  await approvePurchaseOrder(manager, po.id);
  await markPurchaseOrderOrdered(purchasing, po.id);
  const [i1, i2, i3] = po.items;
  await receiveGoods(warehouse, po.id, { lines: [{ poItemId: i1.id, qty: 200 }, { poItemId: i2.id, qty: 40 }, { poItemId: i3.id, qty: 8 }] });

  const req = await createRequisition(employee, {
    purpose: "งานซ่อมบำรุงไลน์ผลิต 2",
    submit: true,
    items: [
      { materialId: gloves.id, requestedQty: 30 },
      { materialId: tape.id, requestedQty: 25 },
    ],
  });
  await approveRequisition(manager, req.id);
  await issueRequisition(warehouse, req.id, { lines: [{ itemId: req.items[1].id, qty: 25 }] });
  await createRequisition(employee, { purpose: "เบิกถุงมือสำหรับพนักงานใหม่", submit: true, items: [{ materialId: gloves.id, requestedQty: 10 }] });

  console.log(`Stock demo created: ${po.docNo} (partially received), ${req.docNo} (partially issued), 1 requisition awaiting approval.`);
}

async function equipmentDemo() {
  if (await prisma.equipment.count()) {
    console.log("Equipment demo already present — skipped.");
    return;
  }
  const [asset, employee, tech] = await Promise.all([as("asset"), as("employee"), as("tech")]);
  const cats = new Map((await prisma.equipmentCategory.findMany()).map((c) => [c.code, c.id]));
  const loc = await prisma.location.findFirstOrThrow({ where: { code: "WH-A" } });
  const ws = await prisma.location.findFirstOrThrow({ where: { code: "WS-1" } });
  const supplier = await prisma.supplier.findFirstOrThrow({ orderBy: { code: "desc" } });
  const drill = await createEquipment(asset, {
    name: "สว่านไฟฟ้าไร้สาย 18V",
    categoryId: cats.get("TOOL")!,
    brand: "Bosch",
    model: "GSR 18V-50",
    serialNumber: "BS-18V-000123",
    registeredAt: "2026-02-10",
    purchasedAt: "2026-02-05",
    purchasePrice: 5890,
    supplierId: supplier.id,
    locationId: loc.id,
    custodianId: tech.id,
    warrantyUntil: "2027-02-05",
  });
  const meter = await createEquipment(asset, {
    name: "มัลติมิเตอร์ดิจิทัล",
    categoryId: cats.get("MEAS")!,
    brand: "Fluke",
    model: "117",
    serialNumber: "FL-117-88812",
    registeredAt: "2026-09-01",
    purchasePrice: 8900,
    locationId: ws.id,
    initialStatus: "IN_USE",
  });
  await createEquipment(asset, { name: "โน้ตบุ๊กงานซ่อมบำรุง", categoryId: cats.get("IT")!, brand: "Lenovo", model: "ThinkPad E14", registeredAt: "2026-10-03", locationId: ws.id });

  const r1 = await createMaintenanceOrder(employee, { equipmentId: drill.id, repairType: "ซ่อมแก้ไข (ชำรุด/เสีย)", urgency: "HIGH", symptom: "แบตเตอรี่ไม่ชาร์จ ไฟสถานะกะพริบแดง" });
  await transitionMaintenance(tech, r1.id, { to: "IN_PROGRESS" });
  await addMaintenanceCost(tech, r1.id, { type: "LABOR", description: "ค่าแรงตรวจเช็ก", quantity: 1, unitCost: 300 });
  await addMaintenanceCost(tech, r1.id, { type: "PARTS", description: "แบตเตอรี่ 18V 2.0Ah", quantity: 1, unitCost: 1450 });
  await updateMaintenanceOrder(tech, r1.id, { repairDetail: "เปลี่ยนแบตเตอรี่ใหม่ ทดสอบชาร์จปกติ" });
  await transitionMaintenance(tech, r1.id, { to: "COMPLETED" });

  const r2 = await createMaintenanceOrder(employee, { equipmentId: meter.id, repairType: "สอบเทียบ", urgency: "NORMAL", symptom: "ค่าที่วัดได้คลาดเคลื่อนเมื่อเทียบกับเครื่องอ้างอิง" });
  await transitionMaintenance(tech, r2.id, { to: "INSPECTING" });
  console.log(`Equipment demo created: 3 items, ${r1.docNo} (completed, 1,750 THB), ${r2.docNo} (open — meter under repair).`);
}

main()
  .catch((e) => {
    console.error(e);
    process.exitCode = 1;
  })
  .finally(() => prisma.$disconnect());
