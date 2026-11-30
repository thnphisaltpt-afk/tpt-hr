import type { Metadata } from "next";
import { Badge } from "@/components/ui/badge";
import { buttonClass } from "@/components/ui/button";
import { DataTable } from "@/components/ui/data-table";
import { EmptyState } from "@/components/ui/empty-state";
import { Icon } from "@/components/ui/icon";
import {
  FilterBar,
  FilterInput,
  FilterSelect,
  MonthYearFilter,
} from "@/components/ui/filter-bar";
import { PageHeader } from "@/components/ui/page-header";
import { Pagination } from "@/components/ui/pagination";
import { Facts, Inspector, Kpi } from "@/components/ui/command";
import { requireActor } from "@/lib/auth/current";
import { can } from "@/lib/authz";
import { prisma } from "@/lib/db";
import { fmtDateTime, fmtNumber } from "@/lib/format";
import {
  param,
  toQuery,
  yearOptions,
  type SearchParams,
} from "@/lib/search-params";
import type { Tone } from "@/lib/status-labels";
import { tzParts } from "@/lib/time";
import {
  AUDIT_ACTION_LABEL,
  AUDIT_MODULE_LABEL,
  listAuditLogs,
} from "@/services/audit-log";

export const metadata: Metadata = { title: "ประวัติการดำเนินการ" };

const TONE: Record<string, Tone> = {
  LOGIN_FAILED: "danger",
  DELETE: "danger",
  CANCEL: "warning",
  REJECT: "warning",
  PERMISSION_CHANGE: "brand",
  EXPORT: "info",
  ADJUST: "warning",
};

/** Field-level change list from the audit entry's old/new JSON. */
function Diff({
  oldValue,
  newValue,
}: {
  oldValue: unknown;
  newValue: unknown;
}) {
  const o = (
    oldValue && typeof oldValue === "object" ? oldValue : {}
  ) as Record<string, unknown>;
  const n = (
    newValue && typeof newValue === "object" ? newValue : {}
  ) as Record<string, unknown>;
  const keys = [...new Set([...Object.keys(o), ...Object.keys(n)])];
  if (keys.length === 0) return <span className="text-muted">-</span>;
  const show = (v: unknown) =>
    v == null ? "-" : typeof v === "object" ? JSON.stringify(v) : String(v);
  return (
    <details open>
      <summary className="cursor-pointer text-xs text-brand">
        ดูค่าเดิม/ค่าใหม่ ({keys.length})
      </summary>
      <dl className="scroll-thin mt-1 max-h-72 max-w-xl space-y-1 overflow-y-auto text-xs">
        {keys.map((k) => (
          <div key={k} className="break-all">
            <dt className="font-medium">{k}</dt>
            <dd className="text-muted">
              {k in o && <s>{show(o[k]).slice(0, 300)}</s>}{" "}
              {k in o && k in n && "→"} {k in n && show(n[k]).slice(0, 300)}
            </dd>
          </div>
        ))}
      </dl>
    </details>
  );
}

export default async function AuditLogsPage({
  searchParams,
}: {
  searchParams: Promise<SearchParams>;
}) {
  const actor = await requireActor("audit:read");
  const sp = await searchParams;
  const query = toQuery(sp);
  const [result, users] = await Promise.all([
    listAuditLogs(query),
    prisma.user.findMany({
      orderBy: { fullName: "asc" },
      select: { id: true, fullName: true },
    }),
  ]);
  const month = Number(param(sp, "month")) || undefined;
  const year = Number(param(sp, "year")) || undefined;
  const t = tzParts(new Date());
  const today = new Date(
    `${t.year}-${String(t.month).padStart(2, "0")}-${String(t.day).padStart(2, "0")}T00:00:00+07:00`,
  );
  const [todayGroups, sessions] = await Promise.all([
    prisma.auditLog.groupBy({
      by: ["action"],
      _count: true,
      where: { createdAt: { gte: today } },
    }),
    prisma.session.count({ where: { expiresAt: { gt: new Date() } } }),
  ]);
  const countOf = (...a: string[]) =>
    todayGroups
      .filter((g) => a.includes(g.action))
      .reduce((n, g) => n + g._count, 0);
  const allToday = todayGroups.reduce((n, g) => n + g._count, 0);
  const selectHref = (id: string) => {
    const q = new URLSearchParams(query);
    q.set("selected", id);
    return `/audit-logs?${q}`;
  };
  const picked =
    result.items.find((l) => l.id === param(sp, "selected")) ??
    result.items[0] ??
    null;
  const raw =
    picked && (picked.oldValue != null || picked.newValue != null)
      ? JSON.stringify({ old: picked.oldValue, new: picked.newValue }, null, 2)
      : null;

  return (
    <>
      <PageHeader
        title="ประวัติการดำเนินการ"
        description="บันทึกกิจกรรมสำคัญทั้งหมด ไม่สามารถแก้ไขหรือลบได้ (ฐานข้อมูลปฏิเสธการแก้ไขโดยตรง)"
        actions={
          can(actor, "report:export") && (
            <a
              href={`/api/audit-logs/export?${query}`}
              className={buttonClass("secondary", "sm")}
            >
              <Icon name="download" size={14} /> ส่งออก CSV
            </a>
          )
        }
      />
      <div className="mb-4 grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-4">
        <Kpi
          featured
          label="กิจกรรมบันทึกวันนี้"
          value={fmtNumber(allToday)}
          unit="รายการ"
          icon="history"
          hint="ทุกการกระทำที่ระบบบันทึกไว้"
        />
        <Kpi
          label="อนุมัติและปรับยอดวันนี้"
          value={fmtNumber(countOf("APPROVE", "REJECT", "ADJUST"))}
          unit="รายการ"
          icon="check"
          tone="info"
          hint="ธุรกรรมที่มีผลกับเอกสารหรือสต็อก"
        />
        <Kpi
          label="เซสชันที่ใช้งานอยู่"
          value={fmtNumber(sessions)}
          unit="เซสชัน"
          icon="user"
          tone="success"
          hint={`เข้าสู่ระบบวันนี้ ${fmtNumber(countOf("LOGIN"))} ครั้ง`}
        />
        <Kpi
          href="/audit-logs?action=LOGIN_FAILED"
          label="เข้าสู่ระบบไม่สำเร็จวันนี้"
          value={fmtNumber(countOf("LOGIN_FAILED"))}
          unit="ครั้ง"
          icon="lock"
          tone="danger"
          accent={countOf("LOGIN_FAILED") ? "danger" : "none"}
          colorValue
          hint="หากสูงผิดปกติควรตรวจสอบ"
        />
      </div>
      <FilterBar basePath="/audit-logs">
        <FilterInput
          label="เลขที่เอกสาร หมายเหตุ หรือชื่อผู้ใช้"
          name="q"
          defaultValue={param(sp, "q")}
        />
        <FilterSelect
          label="ผู้ดำเนินการ"
          name="actorId"
          defaultValue={param(sp, "actorId")}
          options={users.map((u) => ({ value: u.id, label: u.fullName }))}
        />
        <FilterSelect
          label="ประเภทกิจกรรม"
          name="action"
          defaultValue={param(sp, "action")}
          options={Object.entries(AUDIT_ACTION_LABEL).map(([value, label]) => ({
            value,
            label,
          }))}
        />
        <FilterSelect
          label="โมดูล"
          name="module"
          defaultValue={param(sp, "module")}
          options={Object.entries(AUDIT_MODULE_LABEL).map(([value, label]) => ({
            value,
            label,
          }))}
        />
        <FilterInput
          label="ตั้งแต่วันที่"
          name="from"
          type="date"
          defaultValue={param(sp, "from")}
        />
        <FilterInput
          label="ถึงวันที่"
          name="to"
          type="date"
          defaultValue={param(sp, "to")}
        />
        <MonthYearFilter month={month} year={year} years={yearOptions()} />
      </FilterBar>
      <div className="grid items-start gap-4 xl:grid-cols-[minmax(0,1fr)_23rem]">
        <div className="min-w-0">
          <DataTable
            rows={result.items}
            rowKey={(l) => l.id}
            rowHref={(l) => selectHref(l.id)}
            rowClassName={(l) =>
              l.id === picked?.id ? "bg-brand-soft" : undefined
            }
            empty={<EmptyState icon="history" title="ไม่พบประวัติตามตัวกรอง" />}
            columns={[
              {
                header: "วันเวลา",
                className: "whitespace-nowrap",
                cell: (l) => fmtDateTime(l.createdAt),
              },
              {
                header: "ผู้ดำเนินการ",
                className: "whitespace-nowrap",
                cell: (l) =>
                  l.actorName ?? (
                    <span className="text-muted">ระบบ / ไม่ระบุ</span>
                  ),
              },
              {
                header: "กิจกรรม",
                cell: (l) => (
                  <Badge tone={TONE[l.action] ?? "neutral"}>
                    {AUDIT_ACTION_LABEL[l.action] ?? l.action}
                  </Badge>
                ),
              },
              {
                header: "โมดูล",
                className: "whitespace-nowrap",
                cell: (l) => AUDIT_MODULE_LABEL[l.module] ?? l.module,
                hideBelow: "md",
              },
              {
                header: "เลขที่อ้างอิง",
                className: "whitespace-nowrap font-mono text-xs",
                cell: (l) => l.refDocNo ?? "-",
              },
              {
                header: "รายละเอียด",
                className: "min-w-[14rem]",
                cell: (l) => (
                  <p className="line-clamp-2 text-xs text-fg/80">
                    {l.note ??
                      (l.oldValue != null || l.newValue != null
                        ? "มีค่าเดิม/ค่าใหม่ กดเพื่อดู"
                        : "-")}
                  </p>
                ),
              },
              {
                header: "IP",
                className: "whitespace-nowrap font-mono text-xs text-muted",
                cell: (l) => l.ip ?? "-",
                hideBelow: "xl",
              },
            ]}
          />
          <Pagination
            basePath="/audit-logs"
            params={Object.fromEntries(query)}
            page={result.page}
            totalPages={result.totalPages}
            total={result.total}
            pageSize={result.pageSize}
          />
        </div>
        {picked && (
          <div className="no-print min-w-0 xl:sticky xl:top-20">
            <Inspector
              eyebrow={picked.refDocNo ?? "รายละเอียดกิจกรรม"}
              title={AUDIT_ACTION_LABEL[picked.action] ?? picked.action}
              badge={
                <Badge tone={TONE[picked.action] ?? "neutral"}>
                  {AUDIT_MODULE_LABEL[picked.module] ?? picked.module}
                </Badge>
              }
            >
              <Facts
                items={[
                  ["ผู้ดำเนินการ", picked.actorName ?? "ระบบ"],
                  ["วันเวลา", fmtDateTime(picked.createdAt)],
                  ["IP", picked.ip],
                  ["เลขที่อ้างอิง", picked.refDocNo],
                ]}
              />
              {picked.note && (
                <p className="rounded-lg border border-brand/20 bg-brand-soft px-3 py-2 text-[13px]">
                  {picked.note}
                </p>
              )}
              <div>
                <h3 className="mb-1 text-xs font-semibold text-muted">
                  การเปลี่ยนแปลงข้อมูล
                </h3>
                <Diff oldValue={picked.oldValue} newValue={picked.newValue} />
              </div>
              {raw && (
                <details>
                  <summary className="cursor-pointer text-xs font-medium text-brand-ink">
                    ข้อมูลดิบ (JSON)
                  </summary>
                  <pre className="scroll-thin mt-2 max-h-72 overflow-auto rounded-lg bg-slate-900 p-3 font-mono text-[11.5px] leading-relaxed text-slate-100">
                    {raw}
                  </pre>
                </details>
              )}
            </Inspector>
          </div>
        )}
      </div>
    </>
  );
}
