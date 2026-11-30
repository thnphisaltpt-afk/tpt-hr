import { repairTarget } from "@/lib/repair-target";
import type { Metadata } from "next";
import { BulkMenu } from "@/components/ui/bulk-menu";
import { exportHref } from "@/lib/export-href";
import { compactUi } from "@/lib/ui-mode";
import Link from "next/link";
import { BackdatedBadge } from "@/components/ui/backdated-badge";
import { backdatedAt } from "@/lib/backdated";
import { StatusBadge } from "@/components/ui/badge";
import { ButtonLink } from "@/components/ui/button";
import { DataTable, type Column } from "@/components/ui/data-table";
import { EmptyState } from "@/components/ui/empty-state";
import {
  FilterBar,
  FilterInput,
  FilterSelect,
  MonthYearFilter,
} from "@/components/ui/filter-bar";
import { Icon } from "@/components/ui/icon";
import { PageHeader } from "@/components/ui/page-header";
import { Pagination } from "@/components/ui/pagination";
import { Inspector, Kpi, Steps } from "@/components/ui/command";
import { cn } from "@/components/ui/cn";
import { Thumb } from "@/components/ui/thumb";
import { requireActor } from "@/lib/auth/current";
import { can } from "@/lib/authz";
import { prisma } from "@/lib/db";
import {
  fmtDateTime,
  fmtDay,
  fmtMoney,
  fmtMonth,
  fmtNumber,
} from "@/lib/format";
import {
  param,
  toQuery,
  yearOptions,
  type SearchParams,
} from "@/lib/search-params";
import { MAINTENANCE_STATUS, URGENCY } from "@/lib/status-labels";
import { monthRange, tzParts } from "@/lib/time";
import { listMaintenance } from "@/services/maintenance";
import { pmDueEquipment } from "@/services/notification";
import { pmStatus } from "@/lib/equipment-pm";

export const metadata: Metadata = { title: "แจ้งซ่อมและบำรุงรักษา" };

type Row = Awaited<ReturnType<typeof listMaintenance>>["items"][number];

export default async function MaintenanceListPage({
  searchParams,
}: {
  searchParams: Promise<SearchParams>;
}) {
  const actor = await requireActor("maintenance:create");
  const sp = await searchParams;
  const query = toQuery(sp);
  const asList = param(sp, "view") === "list";
  // The board shows up to 100 orders at once; the list pages as before.
  const boardQuery = new URLSearchParams(query);
  boardQuery.set("pageSize", "100");
  boardQuery.delete("page");
  const result = await listMaintenance(actor, asList ? query : boardQuery);
  const scope = can(actor, "maintenance:read") ? {} : { reporterId: actor.id };
  const pmDueList = can(actor, "maintenance:read")
    ? await pmDueEquipment()
    : [];
  const pmDue = pmDueList;
  const overduePm = pmDue.filter(
    (e) => pmStatus(e.nextPmAt)?.state === "overdue",
  ).length;
  const nowParts = tzParts(new Date());
  const thisMonth = monthRange(nowParts.year, nowParts.month);
  const [statusGroups, criticalOpen, doneThisMonth] = await Promise.all([
    prisma.maintenanceOrder.groupBy({
      by: ["status"],
      _count: true,
      where: scope,
    }),
    prisma.maintenanceOrder.count({
      where: {
        ...scope,
        urgency: "CRITICAL",
        status: { notIn: ["COMPLETED", "UNREPAIRABLE", "CANCELLED"] },
      },
    }),
    prisma.maintenanceOrder.findMany({
      where: {
        ...scope,
        status: "COMPLETED",
        completedAt: { gte: thisMonth.start, lt: thisMonth.end },
      },
      select: { reportedAt: true, completedAt: true },
    }),
  ]);
  const countOf = (...s: string[]) =>
    statusGroups
      .filter((g) => s.includes(g.status))
      .reduce((n, g) => n + g._count, 0);
  const avgHours = doneThisMonth.length
    ? doneThisMonth.reduce(
        (n, m) => n + (m.completedAt!.getTime() - m.reportedAt.getTime()),
        0,
      ) /
      doneThisMonth.length /
      3_600_000
    : null;
  const pickedId = param(sp, "selected");
  const picked =
    result.items.find((m) => m.id === pickedId) ??
    result.items.find(
      (m) => !["COMPLETED", "UNREPAIRABLE", "CANCELLED"].includes(m.status),
    ) ??
    result.items[0] ??
    null;
  const costs = picked
    ? await prisma.maintenanceCost.findMany({
        where: { maintenanceOrderId: picked.id },
        orderBy: { createdAt: "asc" },
      })
    : [];
  const link = (extra: Record<string, string | null>) => {
    const q = new URLSearchParams(query);
    for (const [k, v] of Object.entries(extra)) {
      if (v == null) q.delete(k);
      else q.set(k, v);
    }
    return `/maintenance?${q}`;
  };
  const LANES = [
    {
      key: "new",
      title: "รับเรื่องใหม่",
      dot: "bg-danger",
      edge: "border-l-danger",
      statuses: ["NEW", "INSPECTING", "PENDING_APPROVAL"],
    },
    {
      key: "work",
      title: "กำลังซ่อม",
      dot: "bg-info",
      edge: "border-l-info",
      statuses: ["IN_PROGRESS"],
    },
    {
      key: "parts",
      title: "รออะไหล่",
      dot: "bg-brand",
      edge: "border-l-brand",
      statuses: ["WAITING_PARTS"],
    },
    {
      key: "done",
      title: "ปิดงานแล้ว",
      dot: "bg-success",
      edge: "border-l-success",
      statuses: ["COMPLETED", "UNREPAIRABLE"],
    },
  ];
  const ids = [
    ...new Set(
      result.items
        .flatMap((r) => [r.reporterId, r.technicianId])
        .filter((x): x is string => !!x),
    ),
  ];
  const names = new Map(
    (
      await prisma.user.findMany({
        where: { id: { in: ids } },
        select: { id: true, fullName: true },
      })
    ).map((u) => [u.id, u.fullName]),
  );
  const month = Number(param(sp, "month")) || undefined;
  const year = Number(param(sp, "year")) || undefined;
  const onlyOwn = !can(actor, "maintenance:read");

  const columns: Column<Row>[] = [
    {
      header: "เลขที่ใบแจ้งซ่อม",
      className: "whitespace-nowrap",
      cell: (m) => (
        <>
          <Link
            href={`/maintenance/${m.id}`}
            className="font-mono text-brand hover:underline"
          >
            {m.docNo}
          </Link>
          <BackdatedBadge
            show={backdatedAt(m.reportedAt, m.createdAt)}
            at={m.reportedAt}
            keyedAt={m.createdAt}
            className="ml-2"
          />
        </>
      ),
    },
    {
      header: "รูปภาพ",
      cell: (m) => (
        <Thumb
          attachmentId={m.equipment?.images[0]?.attachmentId}
          alt={repairTarget(m).name}
          size={36}
        />
      ),
      hideBelow: "lg",
    },
    {
      header: "รหัส / ทะเบียน",
      className: "whitespace-nowrap font-mono text-xs",
      cell: (m) => repairTarget(m).code,
      hideBelow: "md",
    },
    {
      header: "อุปกรณ์ / รถ / อาการ",
      className: "min-w-[12rem]",
      cell: (m) => (
        <span>
          <span className="block font-medium">
            {m.vehicle && (
              <span className="mr-1 rounded bg-surface-2 px-1 text-[11px] text-muted">
                รถ
              </span>
            )}
            {repairTarget(m).name}
            {m.job && (
              <span className="ml-1 font-mono text-[11px] text-muted">
                · {m.job.docNo}
              </span>
            )}
          </span>
          <span className="line-clamp-1 text-xs text-muted">{m.symptom}</span>
        </span>
      ),
    },
    {
      header: "ความเร่งด่วน",
      cell: (m) => <StatusBadge map={URGENCY} value={m.urgency} />,
      hideBelow: "xl",
    },
    {
      header: "วันที่แจ้ง",
      className: "whitespace-nowrap",
      cell: (m) => fmtDateTime(m.reportedAt),
      hideBelow: "sm",
    },
    {
      header: "ผู้แจ้ง",
      className: "whitespace-nowrap",
      cell: (m) => names.get(m.reporterId) ?? "-",
      hideBelow: "xl",
    },
    {
      header: "ผู้รับผิดชอบ",
      className: "whitespace-nowrap",
      cell: (m) => (m.technicianId ? names.get(m.technicianId) : "-"),
      hideBelow: "lg",
    },
    {
      header: "ค่าใช้จ่าย",
      align: "right",
      cell: (m) => fmtMoney(m.totalCost),
      hideBelow: "md",
    },
    {
      header: "สถานะ",
      cell: (m) => <StatusBadge map={MAINTENANCE_STATUS} value={m.status} />,
    },
    {
      header: "การจัดการ",
      align: "right",
      className: "whitespace-nowrap",
      cell: (m) => (
        <Link
          href={`/maintenance/${m.id}`}
          className="text-sm text-brand hover:underline"
        >
          {can(actor, "maintenance:work") ? "ดู / จัดการ" : "ดูรายละเอียด"}
        </Link>
      ),
    },
  ];

  return (
    <>
      <PageHeader
        title="แจ้งซ่อมและบำรุงรักษา"
        description={`${onlyOwn ? "รายการที่คุณแจ้ง" : "ติดตามปัญหา การซ่อม และค่าใช้จ่าย"}${month && year ? ` · แจ้งใน ${fmtMonth(year, month)}` : ""}`}
        actions={
          <>
            <BulkMenu
              items={[
                can(actor, "maintenance:approve") && { href: "/maintenance/approve", label: "อนุมัติงานซ่อมหลายใบ" },
                { href: exportHref("maintenance", query), label: "ส่งออก Excel", hint: "รายการตามตัวกรองที่ใช้อยู่", download: true },
              ]}
            />
            <ButtonLink href="/maintenance/new">
              <Icon name="plus" size={16} /> แจ้งซ่อม
            </ButtonLink>
          </>
        }
      />
      <div className="mb-4 grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-4">
        <Kpi
          href="/maintenance?status=NEW"
          label="รอดำเนินการ / เปิดใหม่"
          value={fmtNumber(countOf("NEW", "INSPECTING", "PENDING_APPROVAL"))}
          unit="รายการ"
          icon="alert"
          tone="danger"
          accent="danger"
          hint={
            criticalOpen
              ? `เร่งด่วนมาก ${fmtNumber(criticalOpen)} รายการ`
              : "ไม่มีงานเร่งด่วนมาก"
          }
        />
        <Kpi
          href="/maintenance?status=IN_PROGRESS"
          label="กำลังซ่อม"
          value={fmtNumber(countOf("IN_PROGRESS"))}
          unit="งาน"
          icon="maintenance"
          tone="info"
          accent="info"
          hint="มีผู้รับผิดชอบดำเนินการอยู่"
        />
        <Kpi
          href="/maintenance?status=WAITING_PARTS"
          label="รออะไหล่"
          value={fmtNumber(countOf("WAITING_PARTS"))}
          unit="งาน"
          icon="clock"
          tone="warning"
          accent="warning"
          hint="รอชิ้นส่วนก่อนซ่อมต่อ"
        />
        <Kpi
          href="/maintenance?status=COMPLETED"
          label="ซ่อมเสร็จเดือนนี้"
          value={fmtNumber(doneThisMonth.length)}
          unit="งาน"
          icon="check"
          tone="success"
          accent="success"
          hint={
            avgHours != null
              ? `เฉลี่ย ${fmtNumber(avgHours, 1)} ชม. ต่องาน`
              : "ยังไม่มีงานที่ปิดในเดือนนี้"
          }
        />
      </div>
      {pmDue.length > 0 && (
        <details
          className="card group/pm mb-4"
          aria-labelledby="pm-due"
          open={!compactUi()}
        >
          <summary
            id="pm-due"
            className="flex cursor-pointer list-none flex-wrap items-center gap-2 px-4 py-3 text-sm font-semibold [&::-webkit-details-marker]:hidden"
          >
            <Icon name="clock" size={16} className="text-warning" />{" "}
            อุปกรณ์ถึงรอบบำรุงรักษา {fmtNumber(pmDue.length)} รายการ
            {overduePm > 0 && (
              <span className="rounded-full bg-danger/10 px-2 py-px text-xs text-danger">
                เลยกำหนด {fmtNumber(overduePm)}
              </span>
            )}
            <span className="font-normal text-muted">
              ภายใน 7 วันหรือเลยกำหนด และยังไม่มีใบงานเปิดอยู่
            </span>
            <span className="ml-auto text-xs font-medium text-brand group-open/pm:hidden">
              แสดงรายการ
            </span>
            <span className="ml-auto hidden text-xs font-medium text-muted group-open/pm:inline">
              ซ่อน
            </span>
          </summary>
          <div className="border-t border-line px-4 pb-2">
            <ul className="divide-y divide-line">
              {pmDue.map((e) => {
                const st = pmStatus(e.nextPmAt)!;
                return (
                  <li
                    key={e.id}
                    className="flex flex-wrap items-center justify-between gap-2 py-2 text-sm"
                  >
                    <span className="min-w-0">
                      <Link
                        href={`/equipment/${e.id}`}
                        className="font-mono text-brand hover:underline"
                      >
                        {e.code}
                      </Link>{" "}
                      {e.name}
                      <span className="block text-xs text-muted">
                        ครบกำหนด {fmtDay(e.nextPmAt)}
                        {e.pmEveryMonths
                          ? ` · ทุก ${e.pmEveryMonths} เดือน`
                          : ""}{" "}
                        ·{" "}
                        <span
                          className={
                            st.state === "overdue"
                              ? "font-semibold text-danger"
                              : "font-semibold text-warning"
                          }
                        >
                          {st.text}
                        </span>
                      </span>
                    </span>
                    <ButtonLink
                      href={`/maintenance/new?equipmentId=${e.id}&pm=1`}
                      size="sm"
                      variant="secondary"
                    >
                      เปิดใบงานบำรุงรักษา
                    </ButtonLink>
                  </li>
                );
              })}
            </ul>
          </div>
        </details>
      )}
      <FilterBar basePath="/maintenance">
        <FilterInput
          label="เลขที่ รหัส/ชื่ออุปกรณ์ หรืออาการ"
          name="q"
          defaultValue={param(sp, "q")}
        />
        <FilterSelect
          label="สถานะ"
          name="status"
          defaultValue={param(sp, "status")}
          options={[
            { value: "OPEN", label: "ยังไม่เสร็จ (ทุกสถานะที่เปิดอยู่)" },
            ...Object.entries(MAINTENANCE_STATUS).map(([value, s]) => ({
              value,
              label: s.label,
            })),
          ]}
        />
        <MonthYearFilter month={month} year={year} years={yearOptions()} />
      </FilterBar>
      <nav
        aria-label="มุมมอง"
        className="mb-3 inline-flex gap-1 rounded-lg border border-line bg-panel p-1 text-[13px]"
      >
        <Link
          href={link({ view: null, page: null })}
          scroll={false}
          aria-current={!asList ? "true" : undefined}
          className={cn(
            "inline-flex items-center gap-1.5 rounded px-3 py-1 font-medium",
            !asList
              ? "bg-brand-soft font-semibold text-brand-ink"
              : "text-muted hover:text-fg",
          )}
        >
          <Icon name="layers" size={14} /> กระดานงาน
        </Link>
        <Link
          href={link({ view: "list" })}
          scroll={false}
          aria-current={asList ? "true" : undefined}
          className={cn(
            "inline-flex items-center gap-1.5 rounded px-3 py-1 font-medium",
            asList
              ? "bg-brand-soft font-semibold text-brand-ink"
              : "text-muted hover:text-fg",
          )}
        >
          <Icon name="report" size={14} /> ตาราง
        </Link>
      </nav>
      {!asList && (
        <div className="grid items-start gap-4 xl:grid-cols-[minmax(0,1fr)_22rem]">
          {result.items.length === 0 ? (
            <div className="card">
              <EmptyState
                icon="maintenance"
                title="ไม่พบรายการแจ้งซ่อม"
                description={
                  query.size
                    ? "ลองเปลี่ยนหรือล้างตัวกรอง"
                    : "กดปุ่มแจ้งซ่อมเมื่ออุปกรณ์มีปัญหา"
                }
              />
            </div>
          ) : (
            <div className="grid min-w-0 gap-3 sm:grid-cols-2 2xl:grid-cols-4">
              {LANES.map((lane) => {
                const cards = result.items.filter((m) =>
                  lane.statuses.includes(m.status),
                );
                return (
                  <section
                    key={lane.key}
                    className="min-w-0 rounded-lg border border-line bg-surface-2/70 p-2"
                    aria-label={lane.title}
                  >
                    <h2 className="mb-2 flex items-center justify-between px-1 text-[13.5px] font-semibold">
                      <span className="flex items-center gap-1.5">
                        <span
                          className={cn("h-2 w-2 rounded-full", lane.dot)}
                          aria-hidden="true"
                        />{" "}
                        {lane.title}
                      </span>
                      <span className="rounded bg-panel px-1.5 font-mono text-[11px] text-muted">
                        {cards.length}
                      </span>
                    </h2>
                    {cards.length === 0 ? (
                      <p className="rounded border border-dashed border-line-strong px-2 py-5 text-center text-xs text-muted">
                        ไม่มีงาน
                      </p>
                    ) : (
                      <ul className="space-y-2">
                        {cards.slice(0, 12).map((m) => (
                          <li key={m.id}>
                            <Link
                              href={link({ selected: m.id })}
                              scroll={false}
                              aria-current={
                                picked?.id === m.id ? "true" : undefined
                              }
                              className={cn(
                                "block rounded-md border border-l-[3px] bg-panel p-2.5 transition-colors hover:border-brand/40",
                                lane.edge,
                                picked?.id === m.id
                                  ? "ring-2 ring-brand/60"
                                  : "border-line",
                              )}
                            >
                              <span className="flex flex-wrap items-center justify-between gap-1">
                                <span className="font-mono text-[11.5px] font-semibold text-brand-ink">
                                  {m.docNo}
                                </span>
                                {m.urgency === "CRITICAL" ||
                                m.urgency === "HIGH" ? (
                                  <StatusBadge
                                    map={URGENCY}
                                    value={m.urgency}
                                  />
                                ) : null}
                              </span>
                              <span className="mt-1 block text-[13.5px] font-semibold leading-snug text-fg">
                                {m.vehicle
                                  ? `รถ ${m.vehicle.plateNo}`
                                  : repairTarget(m).name}
                              </span>
                              <span className="mt-0.5 line-clamp-2 block text-xs text-muted">
                                {m.symptom}
                              </span>
                              <span className="mt-1.5 flex justify-between gap-2 text-[11.5px] text-muted">
                                <span className="truncate">
                                  {m.technicianId
                                    ? names.get(m.technicianId)
                                    : "ยังไม่จ่ายงาน"}
                                </span>
                                <span className="shrink-0">
                                  {fmtDateTime(m.reportedAt)
                                    .split(" ")
                                    .slice(0, 2)
                                    .join(" ")}
                                </span>
                              </span>
                            </Link>
                          </li>
                        ))}
                        {cards.length > 12 && (
                          <li className="px-1 text-center text-xs text-muted">
                            และอีก {cards.length - 12} งาน ดูได้ในมุมมองตาราง
                          </li>
                        )}
                      </ul>
                    )}
                  </section>
                );
              })}
            </div>
          )}
          {picked && (
            <Inspector
              className="no-print xl:sticky xl:top-20"
              eyebrow={picked.docNo}
              title={repairTarget(picked).name}
              subtitle={repairTarget(picked).code}
              badge={
                <StatusBadge map={MAINTENANCE_STATUS} value={picked.status} />
              }
            >
              {picked.equipment?.images[0] && (
                // eslint-disable-next-line @next/next/no-img-element -- served by the permission-checked attachments API
                <img
                  src={`/api/attachments/${picked.equipment.images[0].attachmentId}`}
                  alt={picked.equipment.name}
                  className="aspect-video w-full rounded-lg object-cover"
                />
              )}
              <p className="text-[13px] text-fg/90">{picked.symptom}</p>
              <div>
                <h3 className="mb-2 text-xs font-semibold text-muted">
                  ลำดับการดำเนินงาน
                </h3>
                <Steps
                  items={[
                    {
                      label: "แจ้งซ่อมเข้าระบบ",
                      detail: `โดย ${names.get(picked.reporterId) ?? "-"}`,
                      at: fmtDateTime(picked.reportedAt),
                      done: true,
                    },
                    {
                      label: "จ่ายงาน",
                      detail: picked.technicianId
                        ? names.get(picked.technicianId)
                        : "ยังไม่กำหนดผู้รับผิดชอบ",
                      done: !!picked.technicianId,
                    },
                    {
                      label: "เริ่มซ่อม",
                      at: picked.startedAt
                        ? fmtDateTime(picked.startedAt)
                        : undefined,
                      done: !!picked.startedAt,
                    },
                    {
                      label: "ปิดงาน",
                      at: picked.completedAt
                        ? fmtDateTime(picked.completedAt)
                        : undefined,
                      done: !!picked.completedAt,
                    },
                  ]}
                />
              </div>
              {costs.length > 0 && (
                <div>
                  <h3 className="mb-1.5 text-xs font-semibold text-muted">
                    ค่าใช้จ่าย ({costs.length} รายการ)
                  </h3>
                  <ul className="divide-y divide-line/70 rounded border border-line text-[13px]">
                    {costs.map((c) => (
                      <li
                        key={c.id}
                        className="flex justify-between gap-3 px-2.5 py-1.5"
                      >
                        <span className="min-w-0 truncate">
                          {c.description}
                        </span>
                        <span className="shrink-0 font-mono">
                          {fmtMoney(c.amount)}
                        </span>
                      </li>
                    ))}
                  </ul>
                </div>
              )}
              <p className="flex items-center justify-between rounded-lg border border-brand/20 bg-brand-soft px-3 py-2 text-[13px]">
                <span>ค่าใช้จ่ายรวม</span>
                <strong className="font-mono text-lg text-brand-ink">
                  {fmtMoney(picked.totalCost)} บาท
                </strong>
              </p>
              <ButtonLink href={`/maintenance/${picked.id}`} className="w-full">
                {can(actor, "maintenance:work")
                  ? "เปิดใบแจ้งซ่อมเพื่อจัดการ"
                  : "ดูรายละเอียด"}
              </ButtonLink>
            </Inspector>
          )}
        </div>
      )}
      {asList && (
        <>
          <DataTable
            columns={columns}
            rows={result.items}
            rowKey={(m) => m.id}
            rowHref={(m) => `/maintenance/${m.id}`}
            rowClassName={(m) =>
              m.urgency === "CRITICAL" &&
              !["COMPLETED", "UNREPAIRABLE", "CANCELLED"].includes(m.status)
                ? "bg-danger/5"
                : undefined
            }
            empty={
              <EmptyState
                icon="maintenance"
                title="ไม่พบรายการแจ้งซ่อม"
                description={query.size ? "ลองเปลี่ยนหรือล้างตัวกรอง" : undefined}
              />
            }
          />
          <Pagination
            basePath="/maintenance"
            params={Object.fromEntries(query)}
            page={result.page}
            totalPages={result.totalPages}
            total={result.total}
            pageSize={result.pageSize}
          />
        </>
      )}
    </>
  );
}
