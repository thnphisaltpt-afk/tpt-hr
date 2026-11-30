import { can, type Actor } from "@/lib/authz";
import { backdatedAt, backdatedDay } from "@/lib/backdated";
import { prisma } from "@/lib/db";
import type { Permission } from "@/lib/permissions";

/**
 * Data for the "ลงข้อมูลย้อนหลัง" page: every kind of entry that can be dated in the past, what is waiting for that
 * step, and what has already been entered after the fact (the yellow "ย้อนหลัง" rows).
 */
export interface BdRow {
  id: string;
  docNo: string;
  title: string;
  href: string;
  /** When it really happened (the date the user gave). */
  at: Date;
  /** When it was saved in the system. */
  keyedAt: Date;
}

export interface BdKind {
  key: string;
  label: string;
  /** "new" = create a document dated in the past; "step" = record a later step of an existing document in the past. */
  group: "new" | "step";
  icon: string;
  /** Any one of these permissions shows the kind. */
  perms: Permission[];
  field: string;
  how: string[];
  create?: { href: string; label: string };
  /** Documents waiting for this step (opened with ?backdate=1). */
  pending?: (a: Actor) => Promise<BdRow[]>;
  pendingAction?: string;
  /** Rows already entered after the fact; undefined when the system keeps no separate "keyed at" time for the step. */
  done?: (a: Actor) => Promise<BdRow[]>;
}

const TAKE = 400; // recent rows scanned per kind; plenty for a company this size
const LIMIT = 50;
const recent = <T extends { at: Date; keyedAt: Date }>(rows: T[]) => rows.sort((a, b) => b.keyedAt.getTime() - a.keyedAt.getTime()).slice(0, LIMIT);

/** Stock movements of one kind whose date is before the time they were saved, one row per document. */
async function backdatedMoves(type: "ISSUE" | "RETURN" | "RECEIPT", refModule: string, href: (refId: string) => string, title: string) {
  const tx = await prisma.stockTransaction.findMany({
    where: { type, refModule },
    orderBy: { createdAt: "desc" },
    take: TAKE * 3,
    select: { refId: true, refDocNo: true, occurredAt: true, createdAt: true },
  });
  const byDoc = new Map<string, BdRow>();
  for (const t of tx) {
    if (!backdatedAt(t.occurredAt, t.createdAt) || byDoc.has(t.refId + t.occurredAt.toISOString())) continue;
    byDoc.set(t.refId + t.occurredAt.toISOString(), { id: t.refId + t.occurredAt.getTime(), docNo: t.refDocNo, title, href: href(t.refId), at: t.occurredAt, keyedAt: t.createdAt });
  }
  return [...byDoc.values()];
}

const own = (a: Actor, perm: Permission, field: string) => (can(a, perm) ? {} : { [field]: a.id });

export const BACKDATE_KINDS: BdKind[] = [
  {
    key: "requisition",
    label: "ใบเบิก",
    group: "new",
    icon: "requisition",
    perms: ["requisition:create"],
    field: "วันที่ขอเบิก",
    how: ["กด “สร้างใบเบิกย้อนหลัง”", "ในกล่อง “วันที่ขอเบิก” เลือกวันเวลาที่ขอเบิกจริงตามใบกระดาษ", "กรอกวัสดุ/อุปกรณ์ตามปกติ แล้วส่งอนุมัติ"],
    create: { href: "/requisitions/new", label: "สร้างใบเบิกย้อนหลัง" },
    done: async (a) =>
      (
        await prisma.requisition.findMany({
          where: own(a, "requisition:read_all", "requesterId"),
          orderBy: { createdAt: "desc" },
          take: TAKE,
          select: { id: true, docNo: true, purpose: true, requestedAt: true, createdAt: true },
        })
      )
        .filter((r) => backdatedAt(r.requestedAt, r.createdAt))
        .map((r) => ({ id: r.id, docNo: r.docNo, title: r.purpose, href: `/requisitions/${r.id}`, at: r.requestedAt, keyedAt: r.createdAt })),
  },
  {
    key: "issue",
    label: "จ่ายของตามใบเบิก",
    group: "step",
    icon: "materials",
    perms: ["stock:issue", "loan:handle"],
    field: "วันเวลาที่จ่ายจริง",
    how: ["เลือกใบเบิกที่รอจ่ายด้านล่าง", "กด “จ่ายวัสดุ” หรือ “จ่ายอุปกรณ์” ในหน้าใบเบิก", "ในช่อง “วันเวลาที่จ่ายจริง” เลือกวันที่จ่ายของจริง แล้วกดยืนยัน"],
    pendingAction: "เปิดเพื่อจ่ายของ",
    pending: async () =>
      (
        await prisma.requisition.findMany({
          where: { status: { in: ["APPROVED", "PARTIALLY_ISSUED"] } },
          orderBy: { requestedAt: "asc" },
          take: LIMIT,
          select: { id: true, docNo: true, purpose: true, requestedAt: true, createdAt: true },
        })
      ).map((r) => ({ id: r.id, docNo: r.docNo, title: r.purpose, href: `/requisitions/${r.id}`, at: r.requestedAt, keyedAt: r.createdAt })),
    done: async () => recent(await backdatedMoves("ISSUE", "requisition", (id) => `/requisitions/${id}`, "จ่ายวัสดุ")),
  },
  {
    key: "loan-return",
    label: "รับคืนอุปกรณ์",
    group: "step",
    icon: "loan",
    perms: ["loan:handle"],
    field: "วันเวลาคืน",
    how: ["เลือกรายการยืมที่ยังไม่คืนด้านล่าง", "ในหน้ารับคืน เลือกอุปกรณ์และสภาพ", "ในช่อง “วันเวลาคืน” เลือกวันที่คืนจริง แล้วกดบันทึก"],
    pendingAction: "เปิดเพื่อรับคืน",
    pending: async () =>
      (
        await prisma.loan.findMany({
          where: { status: { in: ["ON_LOAN", "PARTIALLY_RETURNED"] } },
          orderBy: { dueAt: "asc" },
          take: LIMIT,
          select: { id: true, docNo: true, purpose: true, loanedAt: true, createdAt: true },
        })
      ).map((l) => ({ id: l.id, docNo: l.docNo, title: l.purpose, href: `/loans/${l.id}/return`, at: l.loanedAt ?? l.createdAt, keyedAt: l.createdAt })),
  },
  {
    key: "return",
    label: "ใบคืนวัสดุ",
    group: "new",
    icon: "return",
    perms: ["return:create"],
    field: "วันเวลาที่คืน",
    how: ["กด “สร้างใบคืนวัสดุย้อนหลัง”", "ในช่อง “วันเวลาที่คืน” เลือกวันที่คืนจริง", "ใส่จำนวนที่ใช้ไป/นำมาคืน แล้วส่ง"],
    create: { href: "/material-returns/new", label: "สร้างใบคืนวัสดุย้อนหลัง" },
    done: async (a) =>
      (
        await prisma.materialReturn.findMany({
          where: own(a, "return:read_all", "returnerId"),
          orderBy: { createdAt: "desc" },
          take: TAKE,
          select: { id: true, docNo: true, note: true, returnedAt: true, createdAt: true },
        })
      )
        .filter((r) => backdatedAt(r.returnedAt, r.createdAt))
        .map((r) => ({ id: r.id, docNo: r.docNo, title: r.note || "คืนวัสดุเหลือใช้", href: `/material-returns/${r.id}`, at: r.returnedAt, keyedAt: r.createdAt })),
  },
  {
    key: "return-inspect",
    label: "ตรวจรับวัสดุคืน",
    group: "step",
    icon: "return",
    perms: ["return:inspect"],
    field: "วันเวลาที่ตรวจรับจริง",
    how: ["เลือกใบคืนที่รอตรวจรับด้านล่าง", "กด “ตรวจรับ”", "ในช่อง “วันเวลาที่ตรวจรับจริง” เลือกวันที่รับของจริง แล้วกดยืนยัน"],
    pendingAction: "เปิดเพื่อตรวจรับ",
    pending: async () =>
      (
        await prisma.materialReturn.findMany({
          where: { status: "SUBMITTED" },
          orderBy: { returnedAt: "asc" },
          take: LIMIT,
          select: { id: true, docNo: true, note: true, returnedAt: true, createdAt: true },
        })
      ).map((r) => ({ id: r.id, docNo: r.docNo, title: r.note || "คืนวัสดุเหลือใช้", href: `/material-returns/${r.id}`, at: r.returnedAt, keyedAt: r.createdAt })),
    done: async () => recent(await backdatedMoves("RETURN", "material_return", (id) => `/material-returns/${id}`, "ตรวจรับวัสดุคืน")),
  },
  {
    key: "maintenance",
    label: "แจ้งซ่อม",
    group: "new",
    icon: "maintenance",
    perms: ["maintenance:create"],
    field: "วันเวลาที่แจ้งซ่อม",
    how: ["กด “แจ้งซ่อมย้อนหลัง”", "เลือกอุปกรณ์และกรอกอาการเสีย", "ในช่อง “วันเวลาที่แจ้งซ่อม” เลือกวันที่เสียจริง แล้วกดบันทึก"],
    create: { href: "/maintenance/new", label: "แจ้งซ่อมย้อนหลัง" },
    done: async (a) =>
      (
        await prisma.maintenanceOrder.findMany({
          where: own(a, "maintenance:read", "reporterId"),
          orderBy: { createdAt: "desc" },
          take: TAKE,
          select: { id: true, docNo: true, symptom: true, reportedAt: true, createdAt: true },
        })
      )
        .filter((m) => backdatedAt(m.reportedAt, m.createdAt))
        .map((m) => ({ id: m.id, docNo: m.docNo, title: m.symptom, href: `/maintenance/${m.id}`, at: m.reportedAt, keyedAt: m.createdAt })),
  },
  {
    key: "po",
    label: "ใบสั่งซื้อ",
    group: "new",
    icon: "purchase",
    perms: ["po:write"],
    field: "วันที่สั่งซื้อ",
    how: ["กด “สร้างใบสั่งซื้อย้อนหลัง”", "ในช่อง “วันที่สั่งซื้อ” เลือกวันที่ตามใบสั่งซื้อจริง", "กรอกผู้จำหน่ายและรายการ แล้วบันทึก"],
    create: { href: "/purchase-orders/new", label: "สร้างใบสั่งซื้อย้อนหลัง" },
    done: async (a) =>
      can(a, "po:read")
        ? (
            await prisma.purchaseOrder.findMany({
              orderBy: { createdAt: "desc" },
              take: TAKE,
              select: { id: true, docNo: true, orderDate: true, createdAt: true, supplier: { select: { name: true } } },
            })
          )
            .filter((p) => backdatedDay(p.orderDate, p.createdAt))
            .map((p) => ({ id: p.id, docNo: p.docNo, title: p.supplier.name, href: `/purchase-orders/${p.id}`, at: p.orderDate, keyedAt: p.createdAt }))
        : [],
  },
  {
    key: "receive",
    label: "รับสินค้า",
    group: "step",
    icon: "purchase",
    perms: ["po:receive"],
    field: "วันเวลาที่รับ",
    how: ["เลือกใบสั่งซื้อที่รอรับสินค้าด้านล่าง", "กด “รับสินค้า”", "ในช่องวันเวลาที่รับ เลือกวันที่ของมาถึงจริง แล้วกดบันทึก"],
    pendingAction: "เปิดเพื่อรับสินค้า",
    pending: async () =>
      (
        await prisma.purchaseOrder.findMany({
          where: { status: { in: ["APPROVED", "ORDERED", "PARTIALLY_RECEIVED"] } },
          orderBy: { orderDate: "asc" },
          take: LIMIT,
          select: { id: true, docNo: true, orderDate: true, createdAt: true, supplier: { select: { name: true } } },
        })
      ).map((p) => ({ id: p.id, docNo: p.docNo, title: p.supplier.name, href: `/purchase-orders/${p.id}`, at: p.orderDate, keyedAt: p.createdAt })),
    done: async () =>
      (
        await prisma.goodsReceipt.findMany({
          orderBy: { createdAt: "desc" },
          take: TAKE,
          select: { id: true, docNo: true, receivedAt: true, createdAt: true, purchaseOrder: { select: { id: true, docNo: true } } },
        })
      )
        .filter((g) => backdatedAt(g.receivedAt, g.createdAt))
        .map((g) => ({ id: g.id, docNo: g.docNo, title: `รับสินค้าตาม ${g.purchaseOrder.docNo}`, href: `/purchase-orders/${g.purchaseOrder.id}`, at: g.receivedAt, keyedAt: g.createdAt })),
  },
  {
    key: "stocktake",
    label: "ใบตรวจนับ",
    group: "new",
    icon: "stocktake",
    perms: ["stocktake:count"],
    field: "วันที่ตรวจนับ",
    how: ["กด “สร้างใบตรวจนับย้อนหลัง”", "ในช่อง “วันที่ตรวจนับ” เลือกวันที่นับจริง", "กรอกจำนวนที่นับได้ แล้วส่งตรวจสอบ"],
    create: { href: "/stocktakes/new", label: "สร้างใบตรวจนับย้อนหลัง" },
    done: async (a) =>
      can(a, "stocktake:read")
        ? (
            await prisma.stocktakeSession.findMany({
              orderBy: { createdAt: "desc" },
              take: TAKE,
              select: { id: true, docNo: true, kind: true, countDate: true, createdAt: true },
            })
          )
            .filter((s) => backdatedDay(s.countDate, s.createdAt))
            .map((s) => ({ id: s.id, docNo: s.docNo, title: s.kind === "MATERIAL" ? "ตรวจนับวัสดุ" : "ตรวจนับอุปกรณ์", href: `/stocktakes/${s.id}`, at: s.countDate, keyedAt: s.createdAt }))
        : [],
  },
  {
    key: "trip",
    label: "ใบเบิกรถ",
    group: "new",
    icon: "vehicle",
    perms: ["vehicle:use"],
    field: "วันเวลาออก",
    how: ["กด “เบิกรถย้อนหลัง”", "ในช่อง “วันเวลาออก” เลือกวันเวลาที่ออกรถจริง", "กรอกคนขับ วัตถุประสงค์ เลขไมล์ แล้วบันทึก"],
    create: { href: "/vehicle-trips/new", label: "เบิกรถย้อนหลัง" },
    done: async (a) =>
      (
        await prisma.vehicleTrip.findMany({
          where: own(a, "vehicle:manage", "requesterId"),
          orderBy: { createdAt: "desc" },
          take: TAKE,
          select: { id: true, docNo: true, purpose: true, departAt: true, createdAt: true, vehicle: { select: { plateNo: true } } },
        })
      )
        .filter((t) => backdatedAt(t.departAt, t.createdAt))
        .map((t) => ({ id: t.id, docNo: t.docNo, title: `${t.vehicle.plateNo} · ${t.purpose}`, href: `/vehicle-trips/${t.id}`, at: t.departAt, keyedAt: t.createdAt })),
  },
  {
    key: "trip-return",
    label: "คืนรถ",
    group: "step",
    icon: "vehicle",
    perms: ["vehicle:use"],
    field: "วันเวลาคืน",
    how: ["เลือกใบเบิกรถที่ยังไม่คืนด้านล่าง", "กด “คืนรถ”", "ในช่องวันเวลาคืน เลือกวันที่คืนรถจริง ใส่เลขไมล์ แล้วกดบันทึก"],
    pendingAction: "เปิดเพื่อคืนรถ",
    pending: async (a) =>
      (
        await prisma.vehicleTrip.findMany({
          where: { status: "OUT", ...own(a, "vehicle:manage", "requesterId") },
          orderBy: { departAt: "asc" },
          take: LIMIT,
          select: { id: true, docNo: true, purpose: true, departAt: true, createdAt: true, vehicle: { select: { plateNo: true } } },
        })
      ).map((t) => ({ id: t.id, docNo: t.docNo, title: `${t.vehicle.plateNo} · ${t.purpose}`, href: `/vehicle-trips/${t.id}`, at: t.departAt, keyedAt: t.createdAt })),
  },
  {
    key: "fuel",
    label: "บิลน้ำมัน",
    group: "new",
    icon: "fuel",
    perms: ["vehicle:use"],
    field: "วันเวลาที่เติม",
    how: ["ไปที่หน้าเบิกรถและน้ำมัน แล้วกด “เพิ่มบิลน้ำมัน” (หรือเปิดใบเบิกรถแล้วเพิ่มบิลในใบนั้น)", "ในช่อง “วันเวลาที่เติม” เลือกวันเวลาตามบิลจริง", "กรอกลิตรและราคารวม แล้วบันทึก"],
    create: { href: "/vehicle-trips", label: "ไปหน้าบันทึกบิลน้ำมัน" },
    done: async (a) =>
      (
        await prisma.fuelRecord.findMany({
          where: own(a, "vehicle:manage", "createdById"),
          orderBy: { createdAt: "desc" },
          take: TAKE,
          select: { id: true, billNo: true, filledAt: true, createdAt: true, tripId: true, vehicle: { select: { plateNo: true } } },
        })
      )
        .filter((f) => backdatedAt(f.filledAt, f.createdAt))
        .map((f) => ({ id: f.id, docNo: f.billNo || "บิลน้ำมัน", title: f.vehicle.plateNo, href: f.tripId ? `/vehicle-trips/${f.tripId}` : "/vehicle-trips/fuel", at: f.filledAt, keyedAt: f.createdAt })),
  },
  {
    key: "expense",
    label: "ค่าใช้จ่ายของงาน",
    group: "step",
    icon: "expense",
    perms: ["requisition:create"],
    field: "วันที่จ่าย",
    how: ["เลือกใบเบิกที่อนุมัติแล้วด้านล่าง", "กด “เพิ่มบิลค่าใช้จ่าย”", "ในช่อง “วันที่จ่าย” เลือกวันที่ตามบิลจริง แล้วกดบันทึก"],
    pendingAction: "เปิดเพื่อเพิ่มบิล",
    pending: async (a) =>
      (
        await prisma.requisition.findMany({
          where: { status: { in: ["APPROVED", "PARTIALLY_ISSUED", "ISSUED"] }, ...own(a, "requisition:read_all", "requesterId") },
          orderBy: { requestedAt: "desc" },
          take: LIMIT,
          select: { id: true, docNo: true, purpose: true, requestedAt: true, createdAt: true },
        })
      ).map((r) => ({ id: r.id, docNo: r.docNo, title: r.purpose, href: `/requisitions/${r.id}`, at: r.requestedAt, keyedAt: r.createdAt })),
    done: async (a) =>
      (
        await prisma.requisitionExpense.findMany({
          where: can(a, "requisition:read_all") ? {} : { requisition: { requesterId: a.id } },
          orderBy: { createdAt: "desc" },
          take: TAKE,
          select: { id: true, description: true, paidAt: true, createdAt: true, requisition: { select: { id: true, docNo: true } } },
        })
      )
        .filter((e) => backdatedDay(e.paidAt, e.createdAt))
        .map((e) => ({ id: e.id, docNo: e.requisition.docNo, title: e.description, href: `/requisitions/${e.requisition.id}`, at: e.paidAt, keyedAt: e.createdAt })),
  },
];

export const kindsFor = (a: Actor) => BACKDATE_KINDS.filter((k) => k.perms.some((p) => can(a, p)));
