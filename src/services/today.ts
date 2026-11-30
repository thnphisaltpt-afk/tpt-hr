import { prisma } from "@/lib/db";
import { can, type Actor } from "@/lib/authz";
import { pmStatus } from "@/lib/equipment-pm";
import { warrantySoonRange } from "@/lib/equipment-warranty";
import { vehicleReminders } from "@/lib/vehicle-reminders";
import { OPEN_MAINTENANCE } from "./equipment";
import { pmDueEquipment } from "./notification";
import { currentMileages } from "./vehicle";

/** One line of "งานวันนี้": what to do, how many, where to do it. */
export interface TodayTask {
  key: string;
  label: string;
  count: number;
  unit: string;
  href: string;
  icon: string;
  /** Late work (overdue loans, PM past due, vehicle documents expired) is listed first and marked red. */
  urgent?: boolean;
}

const OUT_LOAN = ["ON_LOAN", "PARTIALLY_RETURNED"] as const;

/**
 * The work waiting for this user today (v1.32), from live data and only for what their role may act on.
 * Shown once a day as a popup after sign-in and from the "งานวันนี้" button in the top bar.
 * Counts only: each line links to the list where the work is done. Lines with nothing to do are left out.
 */
export async function todayTasks(actor: Actor, now = new Date()): Promise<TodayTask[]> {
  const has = (p: Parameters<typeof can>[1]) => can(actor, p);
  const count = async (on: boolean, q: () => Promise<number>) => (on ? q() : 0);

  const [
    reqApprove,
    reqIssue,
    poApprove,
    poReceive,
    mtApprove,
    mtOpen,
    returns,
    stocktakes,
    overdueAll,
    overdueMine,
    lowStock,
    pm,
    vehicles,
    warranty,
  ] = await Promise.all([
    count(has("requisition:approve"), () => prisma.requisition.count({ where: { status: "PENDING_APPROVAL" } })),
    count(has("stock:issue"), () =>
      prisma.requisition.count({ where: { status: { in: ["APPROVED", "PARTIALLY_ISSUED"] } } }),
    ),
    count(has("po:approve"), () => prisma.purchaseOrder.count({ where: { status: "PENDING_APPROVAL" } })),
    count(has("po:receive"), () =>
      prisma.purchaseOrder.count({ where: { status: { in: ["ORDERED", "PARTIALLY_RECEIVED"] } } }),
    ),
    count(has("maintenance:approve"), () => prisma.maintenanceOrder.count({ where: { status: "PENDING_APPROVAL" } })),
    count(has("maintenance:work"), () =>
      prisma.maintenanceOrder.count({
        where: { status: { in: [...OPEN_MAINTENANCE].filter((s) => s !== "PENDING_APPROVAL") } },
      }),
    ),
    count(has("return:inspect"), () => prisma.materialReturn.count({ where: { status: "SUBMITTED" } })),
    count(has("stocktake:approve"), () => prisma.stocktakeSession.count({ where: { status: "SUBMITTED" } })),
    count(has("loan:handle"), () =>
      prisma.loan.count({ where: { status: { in: [...OUT_LOAN] }, dueAt: { lt: now }, items: { some: {} } } }),
    ),
    // Everyone else: only their own loans past the return date.
    count(!has("loan:handle"), () =>
      prisma.loan.count({
        where: { borrowerId: actor.id, status: { in: [...OUT_LOAN] }, dueAt: { lt: now }, items: { some: {} } },
      }),
    ),
    has("material:write") || has("po:write")
      ? prisma
          .$queryRaw<{ n: bigint }[]>`
            SELECT count(*) n FROM materials
            WHERE status = 'ACTIVE' AND reuse_of_id IS NULL AND quantity_on_hand <= min_quantity`
          .then((r) => Number(r[0]?.n ?? 0))
      : 0,
    has("maintenance:read") && (has("maintenance:work") || has("equipment:write")) ? pmDueEquipment(now) : [],
    has("vehicle:manage") ? vehicleDue(now) : { late: 0, soon: 0 },
    count(has("equipment:write") || has("maintenance:work"), () =>
      prisma.equipment.count({ where: { status: { notIn: ["RETIRED", "LOST"] }, warrantyUntil: warrantySoonRange(now) } }),
    ),
  ]);
  const pmLate = pm.filter((e) => pmStatus(e.nextPmAt, now)?.state === "overdue").length;

  const tasks: TodayTask[] = [
    { key: "loan-overdue", label: "อุปกรณ์เกินกำหนดคืน", count: overdueAll, unit: "ใบ", href: "/loans/return", icon: "loan", urgent: true },
    { key: "loan-mine", label: "อุปกรณ์ที่คุณยืมเกินกำหนดคืน", count: overdueMine, unit: "ใบ", href: "/loans?status=OVERDUE", icon: "loan", urgent: true },
    { key: "pm-late", label: "อุปกรณ์เลยรอบบำรุงรักษา", count: pmLate, unit: "รายการ", href: "/maintenance#pm-due", icon: "construction", urgent: true },
    { key: "vehicle-late", label: "รถเลยกำหนดภาษี/พ.ร.บ./ประกัน/เช็กระยะ", count: vehicles.late, unit: "รายการ", href: "/vehicles", icon: "vehicle", urgent: true },
    { key: "req-approve", label: "ใบเบิกรออนุมัติ", count: reqApprove, unit: "ใบ", href: "/requisitions/approve", icon: "requisition" },
    { key: "req-issue", label: "ใบเบิกรอจ่ายของ", count: reqIssue, unit: "ใบ", href: "/requisitions/issue", icon: "materials" },
    { key: "po-approve", label: "ใบสั่งซื้อรออนุมัติ", count: poApprove, unit: "ใบ", href: "/purchase-orders/approve", icon: "purchase" },
    { key: "po-receive", label: "ใบสั่งซื้อรอรับสินค้า", count: poReceive, unit: "ใบ", href: "/purchase-orders/receive", icon: "purchase" },
    { key: "mt-approve", label: "งานซ่อมรออนุมัติ", count: mtApprove, unit: "ใบ", href: "/maintenance/approve", icon: "maintenance" },
    { key: "mt-open", label: "งานซ่อมที่ยังไม่เสร็จ", count: mtOpen, unit: "ใบ", href: "/maintenance?status=OPEN", icon: "maintenance" },
    { key: "pm-soon", label: "อุปกรณ์ถึงรอบบำรุงรักษาใน 7 วัน", count: pm.length - pmLate, unit: "รายการ", href: "/maintenance#pm-due", icon: "construction" },
    { key: "warranty", label: "อุปกรณ์ใกล้หมดประกัน (30 วัน)", count: warranty, unit: "ชิ้น", href: "/equipment?warranty=soon", icon: "equipment" },
    { key: "low-stock", label: "วัสดุใกล้หมด/หมดสต็อก", count: lowStock, unit: "รายการ", href: "/materials?stockStatus=LOW", icon: "alert" },
    { key: "returns", label: "วัสดุคืนรอตรวจรับ", count: returns, unit: "ใบ", href: "/material-returns/inspect", icon: "return" },
    { key: "stocktakes", label: "ใบตรวจนับรออนุมัติ", count: stocktakes, unit: "ใบ", href: "/stocktakes?status=SUBMITTED", icon: "stocktake" },
    { key: "vehicle-soon", label: "รถใกล้ครบกำหนดภาษี/พ.ร.บ./ประกัน/เช็กระยะ", count: vehicles.soon, unit: "รายการ", href: "/vehicles", icon: "vehicle" },
  ];
  return tasks.filter((t) => t.count > 0);
}

/** Vehicle documents and services past due (late) or coming up (soon), across active vehicles. */
async function vehicleDue(now: Date) {
  const vehicles = await prisma.vehicle.findMany({
    where: { isActive: true, disposedAt: null },
    select: { id: true, taxDueAt: true, actDueAt: true, insuranceDueAt: true, nextServiceKm: true, nextServiceAt: true },
  });
  const miles = await currentMileages(vehicles.map((v) => v.id));
  let late = 0;
  let soon = 0;
  for (const v of vehicles)
    for (const r of vehicleReminders(v, miles.get(v.id) ?? null, now)) {
      if (r.state === "overdue") late++;
      else if (r.state === "soon") soon++;
    }
  return { late, soon };
}
