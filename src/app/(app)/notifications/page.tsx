import type { Metadata } from "next";
import Link from "next/link";
import { cn } from "@/components/ui/cn";
import { Kpi } from "@/components/ui/command";
import { FilterBar, FilterSelect } from "@/components/ui/filter-bar";
import { prisma } from "@/lib/db";
import { fmtNumber } from "@/lib/format";
import { tzParts } from "@/lib/time";
import { PageHeader } from "@/components/ui/page-header";
import { Pagination } from "@/components/ui/pagination";
import { requireActor } from "@/lib/auth/current";
import { param, toQuery, type SearchParams } from "@/lib/search-params";
import { listNotifications, NOTIFICATION_LABEL } from "@/services/notification";
import { NotificationList } from "./notification-list";

export const metadata: Metadata = { title: "การแจ้งเตือน" };

export default async function NotificationsPage({
  searchParams,
}: {
  searchParams: Promise<SearchParams>;
}) {
  const actor = await requireActor();
  const sp = await searchParams;
  const query = toQuery(sp);
  const result = await listNotifications(actor, query);
  const groups = await prisma.notification.groupBy({
    by: ["type"],
    _count: true,
    where: { recipientId: actor.id, resolvedAt: null },
  });
  const unreadCount = await prisma.notification.count({
    where: { recipientId: actor.id, resolvedAt: null, readAt: null },
  });
  const countWhere = (f: (t: string) => boolean) =>
    groups.filter((g) => f(g.type)).reduce((n, g) => n + g._count, 0);
  const allActive = countWhere(() => true);
  const URGENT = [
    "OUT_OF_STOCK",
    "LOAN_OVERDUE",
    "EQUIPMENT_EXPIRED",
    "BACKUP_OVERDUE",
  ];
  const activeType = param(sp, "type");
  const chip = (t: string | null) => {
    const q = new URLSearchParams(query);
    q.delete("page");
    if (t) q.set("type", t);
    else q.delete("type");
    return q.size ? `/notifications?${q}` : "/notifications";
  };
  const dayOf = (d: Date) => {
    const p = tzParts(d);
    return `${p.year}-${p.month}-${p.day}`;
  };
  const todayKey = dayOf(new Date());
  return (
    <>
      <PageHeader
        title="การแจ้งเตือน"
        description="รายการที่ต้องดำเนินการตามบทบาทของคุณ ระบบปิดการแจ้งเตือนให้เองเมื่อเรื่องนั้นเสร็จแล้ว"
      />
      <div className="mb-4 grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-4">
        <Kpi
          label="ด่วนที่สุด"
          value={fmtNumber(countWhere((t) => URGENT.includes(t)))}
          unit="รายการ"
          icon="alert"
          tone="danger"
          accent={countWhere((t) => URGENT.includes(t)) ? "danger" : "none"}
          colorValue
          hint="ของหมด ยืมเกินกำหนด อุปกรณ์หมดอายุ"
        />
        <Kpi
          label="รออนุมัติ"
          value={fmtNumber(countWhere((t) => /APPROV|PENDING/.test(t)))}
          unit="เอกสาร"
          icon="requisition"
          tone="warning"
          hint="เอกสารที่รอการตัดสินใจ"
        />
        <Kpi
          label="ซ่อมบำรุง"
          value={fmtNumber(countWhere((t) => t.startsWith("MAINTENANCE")))}
          unit="งาน"
          icon="maintenance"
          tone="info"
          hint="งานซ่อมที่ต้องติดตาม"
        />
        <Kpi
          label="ยังไม่อ่าน"
          value={fmtNumber(unreadCount)}
          unit="รายการ"
          icon="bell"
          tone="brand"
          hint={`จากที่ยังต้องดำเนินการ ${fmtNumber(allActive)} รายการ`}
        />
      </div>
      <nav
        aria-label="หมวดการแจ้งเตือน"
        className="mb-3 flex flex-wrap gap-1.5 text-xs"
      >
        <Link
          href={chip(null)}
          aria-current={!activeType ? "true" : undefined}
          className={cn(
            "rounded px-2.5 py-1.5 font-semibold",
            !activeType
              ? "bg-brand text-white"
              : "border border-line bg-panel text-muted hover:text-fg",
          )}
        >
          ทั้งหมด <span className="font-mono">{allActive}</span>
        </Link>
        {groups.map((g) => (
          <Link
            key={g.type}
            href={chip(g.type)}
            aria-current={activeType === g.type ? "true" : undefined}
            className={cn(
              "rounded px-2.5 py-1.5 font-medium",
              activeType === g.type
                ? "bg-brand text-white"
                : "border border-line bg-panel text-muted hover:text-fg",
            )}
          >
            {NOTIFICATION_LABEL[g.type]}{" "}
            <span className="font-mono">{g._count}</span>
          </Link>
        ))}
      </nav>
      <FilterBar basePath="/notifications">
        <FilterSelect
          label="ประเภท"
          name="type"
          defaultValue={param(sp, "type")}
          options={Object.entries(NOTIFICATION_LABEL).map(([value, label]) => ({
            value,
            label,
          }))}
        />
        <FilterSelect
          label="แสดง"
          name="show"
          defaultValue={param(sp, "show")}
          allLabel="ที่ยังต้องดำเนินการ"
          options={[
            { value: "unread", label: "เฉพาะที่ยังไม่อ่าน" },
            { value: "all", label: "ทั้งหมด (รวมที่จบแล้ว)" },
          ]}
        />
      </FilterBar>
      <NotificationList
        items={result.items.map((n) => ({
          id: n.id,
          type: n.type,
          typeLabel: NOTIFICATION_LABEL[n.type],
          title: n.title,
          body: n.body,
          link: n.link,
          occurredAt: n.occurredAt.toISOString(),
          read: !!n.readAt,
          today: dayOf(n.occurredAt) === todayKey,
          resolved: !!n.resolvedAt,
        }))}
      />
      <Pagination
        basePath="/notifications"
        params={Object.fromEntries(query)}
        page={result.page}
        totalPages={result.totalPages}
        total={result.total}
        pageSize={result.pageSize}
      />
    </>
  );
}
