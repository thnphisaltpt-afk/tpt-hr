import { repairTarget, REPAIR_VEHICLE } from "@/lib/repair-target";
import type { NotificationType, Prisma } from "@prisma/client";
import { prisma } from "@/lib/db";
import type { Actor } from "@/lib/authz";
import type { Permission } from "@/lib/permissions";
import { paged, paging } from "@/lib/api";
import {
  equipmentExpiryDate,
  equipmentExpiryInstant,
  equipmentHasExpired,
} from "@/lib/equipment-expiry";
import { shiftWeek, weekLabel, weekOf } from "@/lib/week";
import { fmtDay } from "@/lib/format";
import { OPEN_MAINTENANCE } from "./equipment";
import { backupHealth, OVERDUE_HOURS } from "./backup";
import { currentMileages } from "./vehicle";
import {
  REMINDER_LABEL,
  todayDateOnly,
  vehicleReminders,
} from "@/lib/vehicle-reminders";
import { pmStatus, PM_SOON_DAYS } from "@/lib/equipment-pm";
import { warrantyDaysLeft, warrantySoonRange, warrantyText } from "@/lib/equipment-warranty";

/**
 * Notifications (SRS 14) are derived from live data. `syncNotifications` recomputes every condition
 * and reconciles the table:
 *  - one row per (condition, recipient), keyed by `dedupe_key` — reloading pages never creates duplicates (SRS 14.3);
 *  - a condition that no longer holds is marked resolved (hidden from the unread count);
 *  - a condition that comes back after being resolved is re-opened as unread with a new time.
 * Recipients are chosen by permission (role), so changing a role's permissions changes who is notified.
 */
export const NOTIFICATION_LABEL: Record<NotificationType, string> = {
  WEEKLY_SUMMARY: "สรุปประจำสัปดาห์",
  BACKUP_OVERDUE: "สำรองข้อมูล",
  VEHICLE_DOC_DUE: "ภาษี/พ.ร.บ./ประกันรถ",
  VEHICLE_SERVICE_DUE: "รถถึงรอบเช็กระยะ",
  EQUIPMENT_PM_DUE: "อุปกรณ์ถึงรอบบำรุงรักษา",
  EQUIPMENT_WARRANTY_DUE: "อุปกรณ์ใกล้หมดประกัน",
  EQUIPMENT_EXPIRED: "อุปกรณ์หมดอายุ",
  LOW_STOCK: "วัสดุเหลือน้อย",
  OUT_OF_STOCK: "วัสดุหมดสต็อก",
  REQUISITION_PENDING_APPROVAL: "ใบเบิกรออนุมัติ",
  REQUISITION_PENDING_ISSUE: "ใบเบิกรอจ่าย",
  PO_PENDING_RECEIPT: "ใบสั่งซื้อรอรับสินค้า",
  LOAN_DUE_SOON: "อุปกรณ์ใกล้ถึงกำหนดคืน",
  LOAN_OVERDUE: "อุปกรณ์เกินกำหนดคืน",
  MAINTENANCE_OPEN: "งานซ่อมค้าง",
  MAINTENANCE_WAITING_PARTS: "งานซ่อมรออะไหล่",
  STOCKTAKE_PENDING_REVIEW: "ตรวจนับรอตรวจสอบ",
};

interface Condition {
  type: NotificationType;
  key: string;
  title: string;
  body?: string;
  refModule: string;
  refId: string;
  link: string;
  occurredAt: Date;
  /** Recipients: holders of any of these permissions, plus explicit user ids; minus `exclude`. */
  to: Permission[];
  users?: string[];
  exclude?: string[];
}

async function currentConditions(now = new Date()): Promise<Condition[]> {
  const settings = await prisma.companySetting.findUnique({ where: { id: 1 } });
  const dueSoon = new Date(
    now.getTime() + (settings?.loanDueSoonDays ?? 2) * 86_400_000,
  );
  const [
    low,
    reqApproval,
    reqIssue,
    pos,
    loans,
    repairs,
    stocktakes,
    equipment,
  ] = await Promise.all([
    prisma.$queryRaw<
      {
        id: string;
        code: string;
        name: string;
        quantity_on_hand: string;
        min_quantity: string;
        updated_at: Date;
      }[]
    >`
      SELECT id, code, name, quantity_on_hand::text, min_quantity::text, updated_at FROM materials
      WHERE status = 'ACTIVE' AND reuse_of_id IS NULL AND quantity_on_hand <= min_quantity`,
    prisma.requisition.findMany({
      where: { status: "PENDING_APPROVAL" },
      select: {
        id: true,
        docNo: true,
        purpose: true,
        requestedAt: true,
        requesterId: true,
      },
    }),
    prisma.requisition.findMany({
      where: { status: { in: ["APPROVED", "PARTIALLY_ISSUED"] } },
      select: { id: true, docNo: true, purpose: true, approvedAt: true },
    }),
    prisma.purchaseOrder.findMany({
      where: { status: { in: ["ORDERED", "PARTIALLY_RECEIVED"] } },
      select: {
        id: true,
        docNo: true,
        expectedAt: true,
        updatedAt: true,
        supplier: { select: { name: true } },
      },
    }),
    prisma.loan.findMany({
      where: {
        status: { in: ["ON_LOAN", "PARTIALLY_RETURNED"] },
        dueAt: { lt: dueSoon },
      },
      select: { id: true, docNo: true, dueAt: true, borrowerId: true },
    }),
    prisma.maintenanceOrder.findMany({
      where: { status: { in: [...OPEN_MAINTENANCE] } },
      select: {
        id: true,
        docNo: true,
        status: true,
        symptom: true,
        reportedAt: true,
        updatedAt: true,
        equipment: { select: { code: true, name: true } },
        vehicle: REPAIR_VEHICLE,
      },
    }),
    prisma.stocktakeSession.findMany({
      where: { status: "SUBMITTED" },
      select: { id: true, docNo: true, updatedAt: true, counterId: true },
    }),
    prisma.equipment.findMany({
      where: { status: { not: "RETIRED" } },
      select: { id: true, code: true, name: true, registeredAt: true },
    }),
  ]);

  const out: Condition[] = [];
  const bk = await backupHealth(now);
  for (const e of await pmDueEquipment(now)) {
    const st = pmStatus(e.nextPmAt, now)!;
    out.push({
      type: "EQUIPMENT_PM_DUE",
      key: `EQUIPMENT_PM:${e.id}:${e.nextPmAt!.toISOString().slice(0, 10)}`,
      title: `${e.code} ${e.name} · ถึงรอบบำรุงรักษา ${st.text}`,
      body: `ครบกำหนด ${fmtDay(e.nextPmAt)}${e.pmEveryMonths ? ` (ทุก ${e.pmEveryMonths} เดือน)` : ""} · กด “เปิดใบงานบำรุงรักษา” ในหน้าอุปกรณ์`,
      refModule: "equipment",
      refId: e.id,
      link: `/equipment/${e.id}`,
      occurredAt: st.state === "overdue" ? e.nextPmAt! : now,
      to: ["equipment:write", "maintenance:work"],
    });
  }
  // Warranty about to run out: a fault found now can still be claimed (v1.35).
  for (const e of await prisma.equipment.findMany({
    where: { status: { notIn: ["RETIRED", "LOST"] }, warrantyUntil: warrantySoonRange(now) },
    select: { id: true, code: true, name: true, warrantyUntil: true },
  })) {
    out.push({
      type: "EQUIPMENT_WARRANTY_DUE",
      key: `EQUIPMENT_WARRANTY:${e.id}:${e.warrantyUntil!.toISOString().slice(0, 10)}`,
      title: `${e.code} ${e.name} · ${warrantyText(warrantyDaysLeft(e.warrantyUntil, now)!)}`,
      body: `ประกันถึง ${fmtDay(e.warrantyUntil)} · ถ้ามีอาการผิดปกติ ควรแจ้งซ่อม/เคลมก่อนหมดประกัน`,
      refModule: "equipment",
      refId: e.id,
      link: `/equipment/${e.id}`,
      occurredAt: now,
      to: ["equipment:write", "maintenance:work"],
    });
  }
  const vehicles = await prisma.vehicle.findMany({
    where: {
      isActive: true,
      disposedAt: null,
      OR: [
        { taxDueAt: { not: null } },
        { actDueAt: { not: null } },
        { insuranceDueAt: { not: null } },
        { nextServiceKm: { not: null } },
        { nextServiceAt: { not: null } },
      ],
    },
    select: {
      id: true,
      plateNo: true,
      taxDueAt: true,
      actDueAt: true,
      insuranceDueAt: true,
      nextServiceKm: true,
      nextServiceAt: true,
    },
  });
  const miles = await currentMileages(vehicles.map((v) => v.id));
  for (const v of vehicles) {
    for (const r of vehicleReminders(v, miles.get(v.id) ?? null, now)) {
      if (r.state === "ok") continue;
      const service = r.kind === "SERVICE";
      const mark = service
        ? `${v.nextServiceKm ?? ""}:${v.nextServiceAt?.toISOString().slice(0, 10) ?? ""}`
        : r.dueAt!.toISOString().slice(0, 10);
      out.push({
        type: service ? "VEHICLE_SERVICE_DUE" : "VEHICLE_DOC_DUE",
        key: `VEHICLE_${r.kind}:${v.id}:${mark}`,
        title: `${v.plateNo} · ${REMINDER_LABEL[r.kind]} ${r.text}`,
        body: service
          ? "บันทึกเช็กระยะในหน้ารถเมื่อเข้าศูนย์แล้ว ระบบจะตั้งรอบถัดไปให้"
          : `ครบกำหนด ${fmtDay(r.dueAt)} · ต่ออายุแล้วให้แก้วันหมดอายุในหน้ารถ`,
        refModule: "vehicle",
        refId: v.id,
        link: `/vehicles/${v.id}`,
        occurredAt: r.dueAt && r.state === "overdue" ? r.dueAt : now,
        to: ["vehicle:manage"],
      });
    }
  }
  if (bk.overdue) {
    const since = bk.lastOk
      ? `สำรองสำเร็จครั้งล่าสุด ${fmtDay(bk.lastOk.at)} (${Math.floor((bk.hoursSince ?? 0) / 24)} วันที่แล้ว)`
      : "ยังไม่เคยสำรองข้อมูลสำเร็จ";
    out.push({
      type: "BACKUP_OVERDUE",
      key: `BACKUP_OVERDUE:${bk.lastOk?.fileName ?? "none"}`,
      title: `ไม่ได้สำรองข้อมูลเกิน ${OVERDUE_HOURS / 24} วัน`,
      body: `${since} · ตรวจว่าเครื่องแม่ข่ายเปิดอยู่ หรือกดสำรองข้อมูลตอนนี้`,
      refModule: "backup",
      refId: "overdue",
      link: "/settings/backup",
      occurredAt: bk.lastOk
        ? new Date(bk.lastOk.at.getTime() + OVERDUE_HOURS * 3_600_000)
        : now,
      to: ["backup:manage"],
    });
  } else if (bk.lastOk?.copyError) {
    out.push({
      type: "BACKUP_OVERDUE",
      key: `BACKUP_COPY:${bk.lastOk.fileName}`,
      title: "คัดลอกไฟล์สำรองไปเก็บนอกเครื่องไม่สำเร็จ",
      body: `${bk.lastOk.copyError} · ไฟล์สำรองยังอยู่ในเครื่องนี้ ตรวจโฟลเดอร์ปลายทางในหน้าสำรองข้อมูล`,
      refModule: "backup",
      refId: "copy",
      link: "/settings/backup",
      occurredAt: bk.lastOk.at,
      to: ["backup:manage"],
    });
  }
  // Each Monday: last week's summary is ready (the next Monday's notice replaces it).
  const lastWeek = shiftWeek(weekOf(now), -1);
  out.push({
    type: "WEEKLY_SUMMARY",
    key: `WEEKLY_SUMMARY:${lastWeek.key}`,
    title: `สรุปประจำสัปดาห์ ${weekLabel(lastWeek)} พร้อมแล้ว`,
    body: "ภาพรวมทุกระบบของสัปดาห์ที่แล้ว เทียบกับสัปดาห์ก่อนหน้า พิมพ์เก็บไว้ได้",
    refModule: "report",
    refId: lastWeek.key,
    link: `/weekly?week=${lastWeek.key}`,
    occurredAt: weekOf(now).start,
    to: ["report:read"],
  });
  for (const eq of equipment) {
    if (!equipmentHasExpired(eq.registeredAt, now)) continue;
    const expiry = equipmentExpiryDate(eq.registeredAt);
    out.push({
      type: "EQUIPMENT_EXPIRED",
      key: `EQUIPMENT_EXPIRED:${eq.id}:${expiry.toISOString().slice(0, 10)}`,
      title: `${eq.code} ${eq.name} หมดอายุ`,
      body: `ขึ้นทะเบียน ${fmtDay(eq.registeredAt)} · หมดอายุ ${fmtDay(expiry)} (ครบ 3 เดือน)`,
      refModule: "equipment",
      refId: eq.id,
      link: `/equipment/${eq.id}`,
      occurredAt: equipmentExpiryInstant(eq.registeredAt),
      to: ["equipment:read"],
    });
  }
  for (const m of low) {
    const zero = Number(m.quantity_on_hand) <= 0;
    out.push({
      type: zero ? "OUT_OF_STOCK" : "LOW_STOCK",
      key: `${zero ? "OUT_OF_STOCK" : "LOW_STOCK"}:${m.id}`,
      title: `${m.code} ${m.name} ${zero ? "หมดสต็อก" : "เหลือน้อย"}`,
      body: `คงเหลือ ${Number(m.quantity_on_hand).toLocaleString()} / ขั้นต่ำ ${Number(m.min_quantity).toLocaleString()}`,
      refModule: "material",
      refId: m.id,
      link: `/materials/${m.id}`,
      occurredAt: m.updated_at,
      to: ["material:write", "po:write"],
    });
  }
  for (const r of reqApproval) {
    out.push({
      type: "REQUISITION_PENDING_APPROVAL",
      key: `REQ_APPROVAL:${r.id}`,
      title: `${r.docNo} รออนุมัติ`,
      body: r.purpose,
      refModule: "requisition",
      refId: r.id,
      link: `/requisitions/${r.id}`,
      occurredAt: r.requestedAt,
      to: ["requisition:approve"],
      exclude: [r.requesterId], // nobody approves their own
    });
  }
  for (const r of reqIssue) {
    out.push({
      type: "REQUISITION_PENDING_ISSUE",
      key: `REQ_ISSUE:${r.id}`,
      title: `${r.docNo} อนุมัติแล้ว รอจ่ายวัสดุ`,
      body: r.purpose,
      refModule: "requisition",
      refId: r.id,
      link: `/requisitions/${r.id}`,
      occurredAt: r.approvedAt ?? now,
      to: ["stock:issue"],
    });
  }
  for (const p of pos) {
    out.push({
      type: "PO_PENDING_RECEIPT",
      key: `PO_RECEIPT:${p.id}`,
      title: `${p.docNo} รอรับสินค้า`,
      body: `${p.supplier.name}${p.expectedAt ? ` · คาดว่าจะได้รับ ${p.expectedAt.toISOString().slice(0, 10)}` : ""}`,
      refModule: "purchase_order",
      refId: p.id,
      link: `/purchase-orders/${p.id}`,
      occurredAt: p.updatedAt,
      to: ["po:receive"],
    });
  }
  for (const l of loans) {
    const overdue = l.dueAt < now;
    out.push({
      type: overdue ? "LOAN_OVERDUE" : "LOAN_DUE_SOON",
      key: `${overdue ? "LOAN_OVERDUE" : "LOAN_DUE_SOON"}:${l.id}`,
      title: `${l.docNo} ${overdue ? "เกินกำหนดคืน" : "ใกล้ถึงกำหนดคืน"}`,
      body: `กำหนดคืน ${l.dueAt.toLocaleString("th-TH-u-ca-gregory", { timeZone: "Asia/Bangkok", dateStyle: "medium", timeStyle: "short" })}`,
      refModule: "loan",
      refId: l.id,
      link: `/loans/${l.id}`,
      occurredAt: overdue ? l.dueAt : now,
      to: ["loan:handle"],
      users: [l.borrowerId],
    });
  }
  for (const r of repairs) {
    const waiting = r.status === "WAITING_PARTS";
    out.push({
      type: waiting ? "MAINTENANCE_WAITING_PARTS" : "MAINTENANCE_OPEN",
      // Keyed by status too, so moving to "waiting for parts" raises a fresh, targeted alert.
      key: `${waiting ? "REP_PARTS" : "REP_OPEN"}:${r.id}`,
      title: `${r.docNo} ${waiting ? "รออะไหล่" : "งานซ่อมค้าง"} (${repairTarget(r).code})`,
      body: r.symptom,
      refModule: "maintenance",
      refId: r.id,
      link: `/maintenance/${r.id}`,
      occurredAt: waiting ? r.updatedAt : r.reportedAt,
      to: waiting
        ? ["maintenance:work", "po:write"]
        : r.status === "PENDING_APPROVAL"
          ? ["maintenance:approve"]
          : ["maintenance:work"],
    });
  }
  for (const s of stocktakes) {
    out.push({
      type: "STOCKTAKE_PENDING_REVIEW",
      key: `STK_REVIEW:${s.id}`,
      title: `${s.docNo} รอตรวจสอบและอนุมัติผลตรวจนับ`,
      refModule: "stocktake",
      refId: s.id,
      link: `/stocktakes/${s.id}`,
      occurredAt: s.updatedAt,
      to: ["stocktake:approve"],
      exclude: [s.counterId],
    });
  }
  return out;
}

/** Equipment due for preventive maintenance within ${PM_SOON_DAYS} days (or overdue) without an open PM work order. */
export async function pmDueEquipment(now = new Date()) {
  const until = new Date(
    todayDateOnly(now).getTime() + (PM_SOON_DAYS + 1) * 86_400_000,
  );
  return prisma.equipment.findMany({
    where: {
      status: { notIn: ["RETIRED", "LOST"] },
      nextPmAt: { not: null, lt: until },
      maintenanceOrders: {
        none: { isPreventive: true, status: { in: [...OPEN_MAINTENANCE] } },
      },
    },
    orderBy: { nextPmAt: "asc" },
    select: {
      id: true,
      code: true,
      name: true,
      nextPmAt: true,
      pmEveryMonths: true,
      status: true,
    },
  });
}

async function usersByPermission() {
  const users = await prisma.user.findMany({
    where: { isActive: true },
    select: {
      id: true,
      roles: {
        select: {
          role: {
            select: {
              permissions: {
                select: { permission: { select: { code: true } } },
              },
            },
          },
        },
      },
    },
  });
  return users.map((u) => ({
    id: u.id,
    perms: new Set(
      u.roles.flatMap((r) => r.role.permissions.map((p) => p.permission.code)),
    ),
  }));
}

let lastSync = 0;
let inFlight: Promise<{
  created: number;
  reopened: number;
  resolved: number;
}> | null = null;

/** Recompute and reconcile. `force` bypasses the 60 s throttle (used by tests and the cron script). */
export async function syncNotifications(
  opts: { force?: boolean; now?: Date } = {},
) {
  if (inFlight) return inFlight;
  if (!opts.force && Date.now() - lastSync < 60_000)
    return { created: 0, reopened: 0, resolved: 0 };
  inFlight = (async () => {
    const now = opts.now ?? new Date();
    const [conditions, users, existing] = await Promise.all([
      currentConditions(now),
      usersByPermission(),
      prisma.notification.findMany({
        select: {
          id: true,
          dedupeKey: true,
          recipientId: true,
          resolvedAt: true,
        },
      }),
    ]);
    const wanted = new Map<string, { c: Condition; recipientId: string }>();
    for (const c of conditions) {
      const ids = new Set([
        ...users
          .filter((u) => c.to.some((p) => u.perms.has(p)))
          .map((u) => u.id),
        ...(c.users ?? []),
      ]);
      for (const ex of c.exclude ?? []) ids.delete(ex);
      for (const id of ids)
        wanted.set(`${c.key}|${id}`, { c, recipientId: id });
    }
    const have = new Map(
      existing.map((n) => [`${n.dedupeKey}|${n.recipientId}`, n]),
    );
    let created = 0;
    let reopened = 0;
    const toCreate: Prisma.NotificationCreateManyInput[] = [];
    for (const [k, { c, recipientId }] of wanted) {
      const row = have.get(k);
      const data = {
        type: c.type,
        title: c.title,
        body: c.body ?? null,
        refModule: c.refModule,
        refId: c.refId,
        link: c.link,
      };
      if (!row) {
        toCreate.push({
          ...data,
          dedupeKey: c.key,
          recipientId,
          occurredAt: c.occurredAt,
        });
        created++;
      } else if (row.resolvedAt) {
        await prisma.notification.update({
          where: { id: row.id },
          data: {
            ...data,
            occurredAt: c.occurredAt,
            readAt: null,
            resolvedAt: null,
          },
        });
        reopened++;
      } else {
        await prisma.notification.update({ where: { id: row.id }, data }); // keep text current (e.g. remaining quantity)
      }
    }
    if (toCreate.length)
      await prisma.notification.createMany({
        data: toCreate,
        skipDuplicates: true,
      });
    const stale = existing
      .filter(
        (n) => !n.resolvedAt && !wanted.has(`${n.dedupeKey}|${n.recipientId}`),
      )
      .map((n) => n.id);
    if (stale.length)
      await prisma.notification.updateMany({
        where: { id: { in: stale } },
        data: { resolvedAt: now },
      });
    lastSync = Date.now();
    return { created, reopened, resolved: stale.length };
  })().finally(() => {
    inFlight = null;
  });
  return inFlight;
}

export async function unreadCount(actor: Actor) {
  await syncNotifications();
  return prisma.notification.count({
    where: { recipientId: actor.id, readAt: null, resolvedAt: null },
  });
}

export async function listNotifications(actor: Actor, query: URLSearchParams) {
  await syncNotifications();
  const p = paging(query);
  const type = query.get("type");
  const show = query.get("show"); // unread | all (default: active = not resolved)
  const where: Prisma.NotificationWhereInput = {
    recipientId: actor.id,
    ...(type ? { type: type as NotificationType } : {}),
    ...(show === "all" ? {} : { resolvedAt: null }),
    ...(show === "unread" ? { readAt: null } : {}),
  };
  const [items, total] = await Promise.all([
    prisma.notification.findMany({
      where,
      orderBy: [
        { readAt: { sort: "asc", nulls: "first" } },
        { occurredAt: "desc" },
      ],
      skip: p.skip,
      take: p.take,
    }),
    prisma.notification.count({ where }),
  ]);
  return paged(items, total, p);
}

/** Mark the actor's own notifications read (by id, or all active). Other users' rows are never touched. */
export async function markRead(actor: Actor, ids: string[] | "all") {
  const r = await prisma.notification.updateMany({
    where: {
      recipientId: actor.id,
      readAt: null,
      ...(ids === "all" ? {} : { id: { in: ids } }),
    },
    data: { readAt: new Date() },
  });
  return { updated: r.count };
}
