import { prisma } from "@/lib/db";
import type { Actor } from "@/lib/authz";
import { syncNotifications } from "./notification";

/**
 * A tiny "has anything changed?" marker for the live-sync poller (no WebSocket needed).
 * Every write in the system — saves, edits, deletes, approvals, QR scans — goes through writeAudit, so the audit log's
 * row count and newest time change whenever data changes. The count also catches a transaction that started earlier
 * but committed after the last poll (its created_at would be older than the newest one already seen).
 * Settings written without an audit row (dismissed suggestions) and this user's unread notifications are included.
 */
let lastSync = 0;
const SYNC_EVERY_MS = 55_000;

export async function changeStamp(actor: Actor, now = Date.now()) {
  // Time-based notifications (OT waiting, certificates expiring at midnight…) are recomputed at most once a minute
  // for the whole server, however many screens are polling.
  if (now - lastSync > SYNC_EVERY_MS) {
    lastSync = now;
    await syncNotifications().catch(() => undefined);
  }
  const [audit, settings, unread] = await Promise.all([
    prisma.auditLog.aggregate({ _count: { _all: true }, _max: { createdAt: true } }),
    prisma.hrSetting.aggregate({ _max: { updatedAt: true } }),
    prisma.notification.count({ where: { recipientId: actor.id, readAt: null, resolvedAt: null } }),
  ]);
  const stamp = [audit._count._all, audit._max.createdAt?.getTime() ?? 0, settings._max.updatedAt?.getTime() ?? 0, unread].join(".");
  return { stamp, unread };
}
