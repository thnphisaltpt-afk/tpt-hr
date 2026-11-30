import type { Metadata } from "next";
import { BulkMenu } from "@/components/ui/bulk-menu";
import { exportHref } from "@/lib/export-href";
import { compactUi } from "@/lib/ui-mode";
import Link from "next/link";
import { BackdatedBadge } from "@/components/ui/backdated-badge";
import { backdatedDay } from "@/lib/backdated";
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
import { Facts, Inspector, Kpi, Panel, Steps } from "@/components/ui/command";
import { cn } from "@/components/ui/cn";
import { prisma } from "@/lib/db";
import { requireActor } from "@/lib/auth/current";
import { can } from "@/lib/authz";
import {
  fmtDateTime,
  fmtDay,
  fmtMoney,
  fmtMonth,
  fmtNumber,
} from "@/lib/format";
import { masterOptions } from "@/lib/options";
import {
  param,
  toQuery,
  yearOptions,
  type SearchParams,
} from "@/lib/search-params";
import { PO_STATUS } from "@/lib/status-labels";
import { dateOnly, monthRange, tzParts } from "@/lib/time";
import { listPurchaseOrders } from "@/services/purchasing";

export const metadata: Metadata = { title: "จัดซื้อ" };

type Row = Awaited<ReturnType<typeof listPurchaseOrders>>["items"][number];

export default async function PurchaseOrdersPage({
  searchParams,
}: {
  searchParams: Promise<SearchParams>;
}) {
  const actor = await requireActor("po:read");
  const compact = compactUi();
  const sp = await searchParams;
  const query = toQuery(sp);
  const [result, opts] = await Promise.all([
    listPurchaseOrders(query),
    masterOptions(),
  ]);
  const month = Number(param(sp, "month")) || undefined;
  const year = Number(param(sp, "year")) || undefined;
  const awaiting = (s: string) => s === "ORDERED" || s === "PARTIALLY_RECEIVED";
  const now = tzParts(new Date());
  const thisMonth = monthRange(now.year, now.month);
  const [groups, monthly, late, events] = await Promise.all([
    prisma.purchaseOrder.groupBy({
      by: ["status"],
      _count: true,
      _sum: { grandTotal: true },
    }),
    prisma.purchaseOrder.aggregate({
      _sum: { grandTotal: true },
      _count: true,
      where: {
        orderDate: dateOnly(thisMonth),
        status: { notIn: ["DRAFT", "CANCELLED"] },
      },
    }),
    prisma.purchaseOrder.count({
      where: {
        status: { in: ["ORDERED", "PARTIALLY_RECEIVED"] },
        expectedAt: { lt: new Date() },
      },
    }),
    can(actor, "audit:read")
      ? prisma.auditLog.findMany({
          where: { module: "purchase_order", action: { notIn: ["EXPORT"] } },
          orderBy: { createdAt: "desc" },
          take: 5,
          select: {
            id: true,
            action: true,
            refDocNo: true,
            actorName: true,
            createdAt: true,
            note: true,
          },
        })
      : [],
  ]);
  const n = (...s: string[]) =>
    groups
      .filter((g) => s.includes(g.status))
      .reduce((t, g) => t + g._count, 0);
  const amount = (...s: string[]) =>
    groups
      .filter((g) => s.includes(g.status))
      .reduce((t, g) => t + Number(g._sum.grandTotal ?? 0), 0);
  const selectHref = (id: string) => {
    const q = new URLSearchParams(query);
    q.set("selected", id);
    return `/purchase-orders?${q}`;
  };
  const pickedId =
    result.items.find((o) => o.id === param(sp, "selected"))?.id ??
    result.items[0]?.id;
  const picked = pickedId
    ? await prisma.purchaseOrder.findUnique({
        where: { id: pickedId },
        include: {
          supplier: { select: { name: true } },
          items: { orderBy: { id: "asc" } },
        },
      })
    : null;
  const STEPS = [
    { label: "รออนุมัติ", status: "PENDING_APPROVAL", s: ["PENDING_APPROVAL"] },
    { label: "อนุมัติแล้ว", status: "APPROVED", s: ["APPROVED"] },
    { label: "สั่งซื้อแล้ว", status: "ORDERED", s: ["ORDERED"] },
    {
      label: "รับบางส่วน",
      status: "PARTIALLY_RECEIVED",
      s: ["PARTIALLY_RECEIVED"],
    },
    { label: "รับครบแล้ว", status: "RECEIVED", s: ["RECEIVED"] },
  ];

  const columns: Column<Row>[] = [
    {
      header: "เลขที่ใบสั่งซื้อ",
      className: "whitespace-nowrap",
      cell: (po) => (
        <>
          <Link
            href={`/purchase-orders/${po.id}`}
            className="font-mono text-brand hover:underline"
          >
            {po.docNo}
          </Link>
          <BackdatedBadge
            show={backdatedDay(po.orderDate, po.createdAt)}
            at={po.orderDate}
            keyedAt={po.createdAt}
            className="ml-2"
          />
        </>
      ),
    },
    {
      header: "วันที่สั่งซื้อ",
      className: "whitespace-nowrap",
      cell: (po) => fmtDay(po.orderDate),
      hideBelow: "md",
    },
    {
      header: "ผู้จำหน่าย",
      className: "min-w-[10rem] max-w-[16rem] truncate",
      cell: (po) => po.supplier.name,
    },
    { header: "ยอดรวม", align: "right", cell: (po) => fmtMoney(po.grandTotal) },
    {
      header: "รับแล้ว",
      align: "right",
      cell: (po) => fmtMoney(po.received),
      hideBelow: "lg",
    },
    {
      header: "ค้างรับ",
      align: "right",
      cell: (po) =>
        awaiting(po.status) ? (
          <span className="text-warning">{fmtMoney(po.outstanding)}</span>
        ) : (
          "-"
        ),
      hideBelow: "lg",
    },
    {
      header: "สถานะ",
      cell: (po) => <StatusBadge map={PO_STATUS} value={po.status} />,
    },
    {
      header: "การจัดการ",
      align: "right",
      className: "whitespace-nowrap",
      cell: (po) => (
        <Link
          href={`/purchase-orders/${po.id}`}
          className="text-sm text-brand hover:underline"
        >
          {can(actor, "po:receive") && awaiting(po.status)
            ? "รับสินค้า"
            : compact
              ? ""
              : "ดูรายละเอียด"}
        </Link>
      ),
    },
  ];

  return (
    <>
      <PageHeader
        title="จัดซื้อ"
        description={`ใบสั่งซื้อและการรับสินค้าเข้าคลัง${month && year ? ` · สั่งซื้อใน ${fmtMonth(year, month)}` : ""}`}
        actions={
          <>
            <BulkMenu
              items={[
                { href: "/purchase-orders/reorder", label: "สั่งซื้อจากของใกล้หมด", hint: "ร่างใบสั่งซื้อแยกตามร้านให้" },
                can(actor, "po:receive") && { href: "/purchase-orders/receive", label: "รับสินค้าหลายใบ", hint: "รับครบทั้งใบในครั้งเดียว" },
                can(actor, "po:approve") && { href: "/purchase-orders/approve", label: `อนุมัติหลายใบ${n("PENDING_APPROVAL") ? ` (รอ ${n("PENDING_APPROVAL")} ใบ)` : ""}` },
                { href: "/purchase-orders/print-many", label: "พิมพ์หลายใบ", hint: "แต่ละใบขึ้นหน้าใหม่" },
                can(actor, "po:write") && { href: "/purchase-orders/drafts", label: "ยกเลิกใบร่าง", hint: "ใบที่บันทึกร่างไว้แต่ไม่ได้ส่ง" },
                { href: exportHref("purchase-orders", query), label: "ส่งออก Excel", hint: "รายการตามตัวกรองที่ใช้อยู่", download: true },
              ]}
            />
            {can(actor, "po:write") && (
              <ButtonLink href="/purchase-orders/new">
                <Icon name="plus" size={16} /> สร้างใบสั่งซื้อ
              </ButtonLink>
            )}
          </>
        }
      />
      <div className="mb-4 grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-4">
        <Kpi
          featured
          href="/purchase-orders?status=AWAITING"
          label="ใบสั่งซื้อเปิดอยู่"
          value={fmtNumber(n("APPROVED", "ORDERED", "PARTIALLY_RECEIVED"))}
          unit="ใบ"
          icon="purchase"
          hint={`มูลค่ารวม ${fmtMoney(amount("APPROVED", "ORDERED", "PARTIALLY_RECEIVED"))} บาท`}
        />
        <Kpi
          href="/purchase-orders?status=PENDING_APPROVAL"
          label="รออนุมัติ"
          value={fmtNumber(n("PENDING_APPROVAL"))}
          unit="ใบ"
          icon="requisition"
          tone="info"
          hint={`มูลค่า ${fmtMoney(amount("PENDING_APPROVAL"))} บาท`}
        />
        <Kpi
          href="/purchase-orders?status=AWAITING"
          label="รอรับสินค้าเข้าคลัง"
          value={fmtNumber(n("ORDERED", "PARTIALLY_RECEIVED"))}
          unit="ใบ"
          icon="download"
          tone="warning"
          accent={late ? "danger" : "none"}
          hint={late ? `เลยกำหนดรับ ${fmtNumber(late)} ใบ` : "ไม่มีใบที่เลยกำหนด"}
        />
        <Kpi
          label="ยอดสั่งซื้อเดือนนี้"
          value={fmtMoney(monthly._sum.grandTotal ?? 0)}
          unit="บาท"
          icon="expense"
          tone="success"
          hint={`${fmtNumber(monthly._count)} ใบ · ${fmtMonth(now.year, now.month)}`}
        />
      </div>
      <section className="card spot mb-4 p-4" aria-labelledby="po-pipeline">
        <h2 id="po-pipeline" className="mb-3 text-[15px] font-semibold">
          วงจรใบสั่งซื้อ
        </h2>
        <ol className="grid gap-2 sm:grid-cols-5">
          {STEPS.map((st, i) => (
            <li key={st.status}>
              <Link
                href={`/purchase-orders?status=${st.status}`}
                aria-current={
                  param(sp, "status") === st.status ? "true" : undefined
                }
                className={cn(
                  "flex items-center gap-2.5 rounded-lg border px-3 py-2 transition-colors hover:border-brand/40",
                  param(sp, "status") === st.status
                    ? "border-brand/50 bg-brand-soft"
                    : "border-line bg-surface",
                )}
              >
                <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-panel font-mono text-[11px] font-semibold text-muted ring-1 ring-line">
                  {String(i + 1).padStart(2, "0")}
                </span>
                <span className="min-w-0 text-[12.5px]">
                  <span className="block truncate text-muted">{st.label}</span>
                  <span className="block font-mono font-semibold text-fg">
                    {fmtNumber(n(...st.s))} ใบ
                  </span>
                </span>
              </Link>
            </li>
          ))}
        </ol>
      </section>
      <FilterBar basePath="/purchase-orders">
        <FilterInput
          label="เลขที่หรือรายการสินค้า"
          name="q"
          defaultValue={param(sp, "q")}
        />
        <FilterSelect
          label="ผู้จำหน่าย"
          name="supplierId"
          defaultValue={param(sp, "supplierId")}
          options={opts.suppliers}
        />
        <FilterSelect
          label="สถานะ"
          name="status"
          defaultValue={param(sp, "status")}
          options={[
            { value: "AWAITING", label: "รอรับสินค้า (สั่งแล้ว + รับบางส่วน)" },
            ...Object.entries(PO_STATUS).map(([value, s]) => ({
              value,
              label: s.label,
            })),
          ]}
        />
        <MonthYearFilter month={month} year={year} years={yearOptions()} />
      </FilterBar>
      <div
        className={
          compact
            ? "min-w-0"
            : "grid items-start gap-4 xl:grid-cols-[minmax(0,1fr)_22rem]"
        }
      >
        <div className="min-w-0">
          <DataTable
            columns={columns}
            rows={result.items}
            rowKey={(po) => po.id}
            rowHref={(po) =>
              compact ? `/purchase-orders/${po.id}` : selectHref(po.id)
            }
            rowClassName={(po) =>
              po.id === picked?.id ? "bg-brand-soft" : undefined
            }
            empty={
              <EmptyState
                icon="purchase"
                title="ไม่พบใบสั่งซื้อ"
                description={query.size ? "ลองเปลี่ยนหรือล้างตัวกรอง" : undefined}
              />
            }
          />
          <Pagination
            basePath="/purchase-orders"
            params={Object.fromEntries(query)}
            page={result.page}
            totalPages={result.totalPages}
            total={result.total}
            pageSize={result.pageSize}
          />
        </div>
        {picked && !compact && (
          <div className="no-print min-w-0 xl:sticky xl:top-20">
            <Inspector
              eyebrow={picked.docNo}
              title={picked.supplier.name}
              badge={<StatusBadge map={PO_STATUS} value={picked.status} />}
            >
              <Steps
                items={[
                  {
                    label: "สร้างใบสั่งซื้อ",
                    at: fmtDay(picked.orderDate),
                    done: true,
                  },
                  {
                    label: "อนุมัติ",
                    at: picked.approvedAt
                      ? fmtDateTime(picked.approvedAt)
                      : undefined,
                    done: !!picked.approvedAt,
                  },
                  {
                    label: "รับสินค้าล่าสุด",
                    at: picked.lastReceivedAt
                      ? fmtDateTime(picked.lastReceivedAt)
                      : undefined,
                    detail: picked.expectedAt
                      ? `กำหนดรับ ${fmtDay(picked.expectedAt)}`
                      : undefined,
                    done: !!picked.lastReceivedAt,
                  },
                ]}
              />
              <div>
                <h3 className="mb-1.5 text-xs font-semibold text-muted">
                  รายการสินค้า ({picked.items.length})
                </h3>
                <ul className="scroll-thin max-h-56 divide-y divide-line/70 overflow-y-auto rounded border border-line text-[13px]">
                  {picked.items.map((i) => (
                    <li key={i.id} className="px-2.5 py-1.5">
                      <span className="flex justify-between gap-2">
                        <span className="min-w-0 truncate font-medium">
                          {i.description}
                        </span>
                        <span className="shrink-0 font-mono text-xs">
                          {fmtNumber(i.receivedQty)} / {fmtNumber(i.orderedQty)}{" "}
                          {i.unitName}
                        </span>
                      </span>
                      <span className="block text-right font-mono text-[11.5px] text-muted">
                        {fmtMoney(i.lineTotal)} บาท
                      </span>
                    </li>
                  ))}
                </ul>
              </div>
              <Facts
                items={[
                  ["มูลค่าสินค้า", `${fmtMoney(picked.subtotal)} บาท`],
                  [
                    "ยอดรวมทั้งสิ้น",
                    <strong key="t" className="font-mono text-brand-ink">
                      {fmtMoney(picked.grandTotal)} บาท
                    </strong>,
                  ],
                ]}
              />
              <ButtonLink
                href={`/purchase-orders/${picked.id}`}
                className="w-full"
              >
                {can(actor, "po:receive") && awaiting(picked.status)
                  ? "เปิดเพื่อรับสินค้า"
                  : "เปิดใบสั่งซื้อ"}
              </ButtonLink>
            </Inspector>
          </div>
        )}
      </div>
      {events.length > 0 && (
        <div className="mt-4">
          <Panel icon="history" title="ประวัติการเคลื่อนไหวล่าสุดของการจัดซื้อ">
            <ul className="divide-y divide-line/70 text-[13px]">
              {events.map((e) => (
                <li
                  key={e.id}
                  className="flex flex-wrap items-center justify-between gap-2 py-1.5"
                >
                  <span className="min-w-0">
                    <span className="font-mono text-xs font-semibold text-brand-ink">
                      {e.refDocNo ?? "-"}
                    </span>{" "}
                    · {e.actorName ?? "ระบบ"} {e.note ? `· ${e.note}` : ""}
                  </span>
                  <span className="text-xs text-muted">
                    {fmtDateTime(e.createdAt)}
                  </span>
                </li>
              ))}
            </ul>
          </Panel>
        </div>
      )}
    </>
  );
}
