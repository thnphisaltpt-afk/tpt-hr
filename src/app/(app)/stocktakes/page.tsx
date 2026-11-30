import type { Metadata } from "next";
import { compactUi } from "@/lib/ui-mode";
import Link from "next/link";
import { BackdatedBadge } from "@/components/ui/backdated-badge";
import { backdatedDay } from "@/lib/backdated";
import { Badge, StatusBadge } from "@/components/ui/badge";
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
import { Facts, Inspector, Kpi } from "@/components/ui/command";
import { requireActor } from "@/lib/auth/current";
import { can } from "@/lib/authz";
import { prisma } from "@/lib/db";
import { fmtDay, fmtMonth, fmtNumber } from "@/lib/format";
import {
  param,
  toQuery,
  yearOptions,
  type SearchParams,
} from "@/lib/search-params";
import { STOCKTAKE_STATUS } from "@/lib/status-labels";
import { listStocktakes } from "@/services/stocktake";

export const metadata: Metadata = { title: "ตรวจนับทรัพย์สิน" };

type Row = Awaited<ReturnType<typeof listStocktakes>>["items"][number];

export default async function StocktakesPage({
  searchParams,
}: {
  searchParams: Promise<SearchParams>;
}) {
  const actor = await requireActor("stocktake:read");
  const compact = compactUi();
  const sp = await searchParams;
  const query = toQuery(sp);
  const result = await listStocktakes(query);
  const ids = [
    ...new Set(
      result.items
        .flatMap((s) => [s.counterId, s.locationId])
        .filter((x): x is string => !!x),
    ),
  ];
  const [users, locations] = await Promise.all([
    prisma.user.findMany({
      where: { id: { in: ids } },
      select: { id: true, fullName: true },
    }),
    prisma.location.findMany({ where: { id: { in: ids } } }),
  ]);
  const name = new Map(users.map((u) => [u.id, u.fullName]));
  const loc = new Map(locations.map((l) => [l.id, `${l.code} · ${l.name}`]));
  const month = Number(param(sp, "month")) || undefined;
  const year = Number(param(sp, "year")) || undefined;

  // Figures cover rounds still in progress (being counted or waiting for approval).
  const liveItems = await prisma.stocktakeItem.findMany({
    where: { session: { status: { in: ["COUNTING", "SUBMITTED"] } } },
    select: { countedQty: true, variance: true },
  });
  const countedN = liveItems.filter((i) => i.countedQty !== null).length;
  const varianceN = liveItems.filter(
    (i) => i.variance && !i.variance.isZero(),
  ).length;
  const pendingReview = await prisma.stocktakeSession.count({
    where: { status: "SUBMITTED" },
  });
  const pct = liveItems.length ? (countedN / liveItems.length) * 100 : null;
  const selectHref = (id: string) => {
    const q = new URLSearchParams(query);
    q.set("selected", id);
    return `/stocktakes?${q}`;
  };
  const pickedRow =
    result.items.find((s) => s.id === param(sp, "selected")) ??
    result.items[0] ??
    null;
  const pickedItems = pickedRow
    ? await prisma.stocktakeItem.findMany({
        where: {
          sessionId: pickedRow.id,
          NOT: { variance: 0 },
          variance: { not: null },
        },
        take: 8,
        select: {
          id: true,
          systemQty: true,
          countedQty: true,
          variance: true,
          varianceReason: true,
          materialId: true,
          equipmentId: true,
        },
      })
    : [];
  const [itemMats, itemEqs] = await Promise.all([
    prisma.material.findMany({
      where: {
        id: {
          in: pickedItems.flatMap((i) => (i.materialId ? [i.materialId] : [])),
        },
      },
      select: { id: true, code: true, name: true },
    }),
    prisma.equipment.findMany({
      where: {
        id: {
          in: pickedItems.flatMap((i) =>
            i.equipmentId ? [i.equipmentId] : [],
          ),
        },
      },
      select: { id: true, code: true, name: true },
    }),
  ]);
  const thing = new Map([...itemMats, ...itemEqs].map((x) => [x.id, x]));

  const columns: Column<Row>[] = [
    {
      header: "เลขที่ใบตรวจนับ",
      className: "whitespace-nowrap",
      cell: (s) => (
        <>
          <Link
            href={`/stocktakes/${s.id}`}
            className="font-mono text-brand hover:underline"
          >
            {s.docNo}
          </Link>
          <BackdatedBadge
            show={backdatedDay(s.countDate, s.createdAt)}
            at={s.countDate}
            keyedAt={s.createdAt}
            className="ml-2"
          />
        </>
      ),
    },
    {
      header: "วันที่ตรวจนับ",
      className: "whitespace-nowrap",
      cell: (s) => fmtDay(s.countDate),
    },
    {
      header: "ประเภท",
      cell: (s) => (s.kind === "MATERIAL" ? "วัสดุ" : "อุปกรณ์"),
    },
    {
      header: "สถานที่",
      className: "whitespace-nowrap",
      cell: (s) => (s.locationId ? loc.get(s.locationId) : "ทั้งหมด"),
      hideBelow: "lg",
    },
    {
      header: "ผู้ตรวจนับ",
      className: "whitespace-nowrap",
      cell: (s) => name.get(s.counterId) ?? "-",
      hideBelow: "xl",
    },
    {
      header: "นับแล้ว",
      align: "right",
      cell: (s) => `${s.counted}/${s.itemCount}`,
      hideBelow: "md",
    },
    {
      header: "ผลต่าง",
      align: "right",
      cell: (s) =>
        s.varianceCount ? (
          <Badge tone="warning">{s.varianceCount} รายการ</Badge>
        ) : (
          <span className="text-muted">-</span>
        ),
    },
    {
      header: "สถานะ",
      cell: (s) => <StatusBadge map={STOCKTAKE_STATUS} value={s.status} />,
    },
  ];

  return (
    <>
      <PageHeader
        title="ตรวจนับทรัพย์สิน"
        help="ยอดสต็อกเปลี่ยนเมื่อผู้มีสิทธิ์อนุมัติผลตรวจนับเท่านั้น"
        description={`เทียบยอดในระบบกับจำนวนจริง${month && year ? ` · ${fmtMonth(year, month)}` : ""}`}
        actions={
          can(actor, "stocktake:count") && (
            <ButtonLink href="/stocktakes/new">
              <Icon name="plus" size={16} /> สร้างใบตรวจนับ
            </ButtonLink>
          )
        }
      />
      <div className="mb-4 grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-4">
        <Kpi
          featured
          label="ความคืบหน้าการตรวจนับ"
          value={pct != null ? `${fmtNumber(pct, 1)}%` : "-"}
          icon="stocktake"
          hint={
            liveItems.length
              ? `นับแล้ว ${fmtNumber(countedN)} จาก ${fmtNumber(liveItems.length)} รายการ`
              : "ไม่มีรอบที่กำลังนับ"
          }
        />
        <Kpi
          label="นับแล้วตรงกัน"
          value={fmtNumber(countedN - varianceN)}
          unit="รายการ"
          icon="check"
          tone="success"
          accent="success"
          colorValue
          hint="ในรอบที่ยังไม่จบ"
        />
        <Kpi
          label="ยอดคลาดเคลื่อน"
          value={fmtNumber(varianceN)}
          unit="รายการ"
          icon="alert"
          tone="danger"
          accent={varianceN ? "danger" : "none"}
          colorValue
          hint="ระบบกับของจริงไม่ตรงกัน"
        />
        <Kpi
          href="/stocktakes?status=SUBMITTED"
          label="รอตรวจสอบ / อนุมัติ"
          value={fmtNumber(pendingReview)}
          unit="รอบ"
          icon="requisition"
          tone="warning"
          hint="ยอดเปลี่ยนเมื่ออนุมัติแล้วเท่านั้น"
        />
      </div>
      <FilterBar basePath="/stocktakes">
        <FilterInput
          label="เลขที่ใบตรวจนับ"
          name="q"
          defaultValue={param(sp, "q")}
        />
        <FilterSelect
          label="ประเภท"
          name="kind"
          defaultValue={param(sp, "kind")}
          options={[
            { value: "MATERIAL", label: "วัสดุ" },
            { value: "EQUIPMENT", label: "อุปกรณ์" },
          ]}
        />
        <FilterSelect
          label="สถานะ"
          name="status"
          defaultValue={param(sp, "status")}
          options={Object.entries(STOCKTAKE_STATUS).map(([value, s]) => ({
            value,
            label: s.label,
          }))}
        />
        <MonthYearFilter month={month} year={year} years={yearOptions()} />
      </FilterBar>
      <div
        className={
          compact
            ? "min-w-0"
            : "grid items-start gap-4 xl:grid-cols-[minmax(0,1fr)_21rem]"
        }
      >
        <div className="min-w-0">
          <DataTable
            columns={columns}
            rows={result.items}
            rowKey={(s) => s.id}
            rowHref={(s) =>
              compact ? `/stocktakes/${s.id}` : selectHref(s.id)
            }
            rowClassName={(s) =>
              s.id === pickedRow?.id ? "bg-brand-soft" : undefined
            }
            empty={
              <EmptyState
                icon="stocktake"
                title="ไม่พบใบตรวจนับ"
                description={query.size ? "ลองเปลี่ยนหรือล้างตัวกรอง" : undefined}
              />
            }
          />
          <Pagination
            basePath="/stocktakes"
            params={Object.fromEntries(query)}
            page={result.page}
            totalPages={result.totalPages}
            total={result.total}
            pageSize={result.pageSize}
          />
        </div>
        {pickedRow && !compact && (
          <div className="no-print min-w-0 xl:sticky xl:top-20">
            <Inspector
              eyebrow={pickedRow.docNo}
              title={
                pickedRow.kind === "MATERIAL" ? "ตรวจนับวัสดุ" : "ตรวจนับอุปกรณ์"
              }
              badge={
                <StatusBadge map={STOCKTAKE_STATUS} value={pickedRow.status} />
              }
            >
              <Facts
                items={[
                  ["วันที่ตรวจนับ", fmtDay(pickedRow.countDate)],
                  ["ผู้ตรวจนับ", name.get(pickedRow.counterId)],
                  [
                    "สถานที่",
                    pickedRow.locationId
                      ? loc.get(pickedRow.locationId)
                      : "ทั้งหมด",
                  ],
                  ["นับแล้ว", `${pickedRow.counted} / ${pickedRow.itemCount}`],
                ]}
              />
              <div>
                <h3 className="mb-1.5 text-xs font-semibold text-muted">
                  รายการที่คลาดเคลื่อน ({fmtNumber(pickedRow.varianceCount)})
                </h3>
                {pickedItems.length === 0 ? (
                  <p className="rounded border border-dashed border-line-strong px-3 py-4 text-center text-xs text-muted">
                    ไม่มีผลต่าง
                  </p>
                ) : (
                  <ul className="divide-y divide-line/70 rounded border border-line text-[13px]">
                    {pickedItems.map((i) => {
                      const t = thing.get(i.materialId ?? i.equipmentId ?? "");
                      return (
                        <li key={i.id} className="px-2.5 py-1.5">
                          <span className="flex justify-between gap-2">
                            <span className="min-w-0 truncate font-medium">
                              {t?.name ?? "-"}
                            </span>
                            <span className="shrink-0 font-mono font-semibold text-danger">
                              {Number(i.variance) > 0 ? "+" : ""}
                              {fmtNumber(i.variance)}
                            </span>
                          </span>
                          <span className="block text-[11.5px] text-muted">
                            ระบบ {fmtNumber(i.systemQty)} · นับได้{" "}
                            {fmtNumber(i.countedQty)}
                            {i.varianceReason ? ` · ${i.varianceReason}` : ""}
                          </span>
                        </li>
                      );
                    })}
                  </ul>
                )}
              </div>
              <ButtonLink
                href={`/stocktakes/${pickedRow.id}`}
                className="w-full"
              >
                เปิดใบตรวจนับ
              </ButtonLink>
            </Inspector>
          </div>
        )}
      </div>
    </>
  );
}
