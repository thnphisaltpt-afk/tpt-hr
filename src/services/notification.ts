import type { NotificationType, Prisma } from "@prisma/client";
import { prisma } from "@/lib/db";
import type { Actor } from "@/lib/authz";
import type { Permission } from "@/lib/permissions";
import { paged, paging } from "@/lib/api";
import { fmtDay } from "@/lib/format";
import { addDays, todayDate } from "@/lib/workday";
import { backupHealth, OVERDUE_HOURS } from "./backup";
import { CLOCK_SKEW_LIMIT_S, TRAINING_SOON_DAYS } from "./today";
import { computeSuggestions } from "./warning";

/**
 * Notifications are derived from live data. `syncNotifications` recomputes every condition and reconciles the table:
 *  - one row per (condition, recipient), keyed by `dedupe_key` — reloading pages never creates duplicates;
 *  - a condition that no longer holds is marked resolved (hidden from the unread count);
 *  - a condition that comes back after being resolved is re-opened as unread with a new time.
 * Recipients are chosen by permission (role), so changing a role's permissions changes who is notified.
 */
export const NOTIFICATION_LABEL: Record<NotificationType, string> = {
  OT_PENDING: "OT รออนุมัติ",
  LEAVE_PENDING: "ใบลารออนุมัติ",
  SIGNUP_PENDING: "ผู้สมัครใช้งานรออนุมัติ",
  MISSING_CLOCK_OUT: "ลืมลงเวลาออก",
  TRAINING_EXPIRING: "ใบเซอร์ใกล้หมดอายุ",
  TRAINING_EXPIRED: "ใบเซอร์หมดอายุ",
  DOCUMENT_MISSING: "เอกสารประจำตัวไม่ครบ",
  WARNING_SUGGESTED: "ควรออกหนังสือตักเตือน",
  WARNING_UNSIGNED: "หนังสือตักเตือนรอรับทราบ",
  DEVICE_CLOCK_SKEW: "นาฬิกาเครื่องสแกนไม่ตรง",
  BACKUP_OVERDUE: "สำรองข้อมูล",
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
  const today = todayDate(now);
  const soon = addDays(today, TRAINING_SOON_DAYS);
  const person = { select: { code: true, fullName: true } } as const;
  const [ots, leaves, signups, trainings, devices, bk] = await Promise.all([
    prisma.otRequest.findMany({ where: { status: "PENDING" }, include: { employee: person } }),
    prisma.leaveRecord.findMany({ where: { status: "PENDING" }, include: { employee: person } }),
    prisma.user.findMany({ where: { isActive: false, signupRequestedAt: { not: null } }, select: { id: true, username: true, fullName: true, signupRequestedAt: true } }),
    prisma.trainingRecord.findMany({ where: { expiryDate: { lte: soon }, employee: { status: "ACTIVE" } }, include: { employee: person } }),
    prisma.scanDevice.findMany({ where: { isActive: true, OR: [{ clockSkewS: { gt: CLOCK_SKEW_LIMIT_S } }, { clockSkewS: { lt: -CLOCK_SKEW_LIMIT_S } }] } }),
    backupHealth(now),
  ]);
  const [unsigned, suggestions] = await Promise.all([
    prisma.warningLetter.findMany({ where: { status: "ISSUED", employee: { userId: { not: null } } }, include: { employee: { select: { userId: true } } } }),
    computeSuggestions(now),
  ]);
  const out: Condition[] = [];

  for (const w of unsigned)
    out.push({
      type: "WARNING_UNSIGNED",
      key: `WARNING_UNSIGNED:${w.id}`,
      title: `หนังสือตักเตือน ${w.docNo} รอลงชื่อรับทราบ`,
      body: `${w.levelText} กรณี${w.type}`,
      refModule: "warning",
      refId: w.id,
      link: `/warnings/${w.id}`,
      occurredAt: w.createdAt,
      to: [],
      users: [w.employee.userId!],
    });
  for (const g of suggestions)
    out.push({
      type: "WARNING_SUGGESTED",
      key: `WARNING_SUGGESTED:${g.key}`,
      title: `ควรออกหนังสือตักเตือน · ${g.employeeName}`,
      body: g.reason,
      refModule: "warning",
      refId: g.employeeId,
      link: "/warnings",
      occurredAt: now,
      to: ["warning:write"],
    });

  for (const o of ots)
    out.push({
      type: "OT_PENDING",
      key: `OT_PENDING:${o.id}`,
      title: `OT รออนุมัติ · ${o.employee.fullName}`,
      body: `${fmtDay(o.workDate)} ${o.startTime}–${o.endTime} (${o.hours} ชม.)${o.reason ? ` · ${o.reason}` : ""}`,
      refModule: "ot",
      refId: o.id,
      link: `/ot/${o.id}`,
      occurredAt: o.createdAt,
      to: ["ot:approve"],
      exclude: o.requestedById ? [o.requestedById] : [],
    });
  for (const l of leaves)
    out.push({
      type: "LEAVE_PENDING",
      key: `LEAVE_PENDING:${l.id}`,
      title: `${l.type} รออนุมัติ · ${l.employee.fullName}`,
      body: `${fmtDay(l.fromDate)}${l.toDate.getTime() !== l.fromDate.getTime() ? ` – ${fmtDay(l.toDate)}` : ""} (${l.days} วัน)`,
      refModule: "leave",
      refId: l.id,
      link: `/leave/${l.id}`,
      occurredAt: l.createdAt,
      to: ["leave:approve"],
      exclude: l.requestedById ? [l.requestedById] : [],
    });
  for (const u of signups)
    out.push({
      type: "SIGNUP_PENDING",
      key: `SIGNUP_PENDING:${u.id}`,
      title: `ผู้สมัครใช้งานรออนุมัติ · ${u.fullName}`,
      body: `ชื่อผู้ใช้ ${u.username}`,
      refModule: "user",
      refId: u.id,
      link: "/settings/users?status=pending",
      occurredAt: u.signupRequestedAt ?? now,
      to: ["user:manage"],
    });
  // A missing clock-out is shown on "งานของฉัน" only (not notified): the old app counted such days up to 17:00 as a
  // matter of course, so one notification per entry would be noise.
  for (const t of trainings) {
    const expired = t.expiryDate! < today;
    out.push({
      type: expired ? "TRAINING_EXPIRED" : "TRAINING_EXPIRING",
      key: `${expired ? "TRAINING_EXPIRED" : "TRAINING_EXPIRING"}:${t.id}`,
      title: `${expired ? "ใบเซอร์หมดอายุ" : "ใบเซอร์ใกล้หมดอายุ"} · ${t.employee.fullName}`,
      body: `${t.course} หมดอายุ ${fmtDay(t.expiryDate)}`,
      refModule: "training",
      refId: t.id,
      link: `/training?expiry=${expired ? "expired" : "soon"}`,
      occurredAt: expired ? t.expiryDate! : addDays(t.expiryDate!, -TRAINING_SOON_DAYS),
      to: ["training:write"],
    });
  }
  for (const d of devices)
    out.push({
      type: "DEVICE_CLOCK_SKEW",
      key: `DEVICE_CLOCK_SKEW:${d.id}`,
      title: `นาฬิกาเครื่องสแกน "${d.name}" ไม่ตรง`,
      body: `ต่างจากเครื่องหลัก ${Math.round(Math.abs(d.clockSkewS ?? 0) / 60)} นาที · ระบบใช้เวลาของเครื่องหลักบันทึก แต่ควรตั้งเวลาเครื่องให้ตรง`,
      refModule: "scan_device",
      refId: d.id,
      link: "/scan",
      occurredAt: d.lastSeenAt ?? now,
      to: ["time:devices"],
    });
  if (bk.overdue) {
    const since = bk.lastOk
      ? `สำรองสำเร็จครั้งล่าสุด ${fmtDay(bk.lastOk.at)} (${Math.floor((bk.hoursSince ?? 0) / 24)} วันที่แล้ว)`
      : "ยังไม่เคยสำรองข้อมูลสำเร็จ";
    out.push({
      type: "BACKUP_OVERDUE",
      key: `BACKUP_OVERDUE:${bk.lastOk?.fileName ?? "none"}`,
      title: `ไม่ได้สำรองข้อมูลเกิน ${OVERDUE_HOURS / 24} วัน`,
      body: `${since} · ตรวจว่าเครื่องหลักเปิดอยู่ หรือกดสำรองข้อมูลตอนนี้`,
      refModule: "backup",
      refId: "overdue",
      link: "/settings/backup",
      occurredAt: bk.lastOk ? new Date(bk.lastOk.at.getTime() + OVERDUE_HOURS * 3_600_000) : now,
      to: ["backup:manage"],
    });
  }
  return out;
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
