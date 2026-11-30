import type { Metadata } from "next";
import Link from "next/link";
import { StatusBadge } from "@/components/ui/badge";
import { buttonClass } from "@/components/ui/button";
import { EmptyState } from "@/components/ui/empty-state";
import { Icon } from "@/components/ui/icon";
import { PageHeader } from "@/components/ui/page-header";
import { requireActor } from "@/lib/auth/current";
import { can } from "@/lib/authz";
import { prisma } from "@/lib/db";
import { fmtDate } from "@/lib/format";
import { param, type SearchParams } from "@/lib/search-params";
import {
  EQUIPMENT_STATUS,
  PO_STATUS,
  REQUISITION_STATUS,
} from "@/lib/status-labels";

export const metadata: Metadata = { title: "ค้นหา" };

/** Global search across codes, names and document numbers — only within what the user may see. */
export default async function SearchPage({
  searchParams,
}: {
  searchParams: Promise<SearchParams>;
}) {
  const actor = await requireActor();
  const q = param(await searchParams, "q")?.slice(0, 100);
  const like = q ? { contains: q, mode: "insensitive" as const } : undefined;

  const [materials, equipment, requisitions, pos] = like
    ? await Promise.all([
        can(actor, "material:read")
          ? prisma.material.findMany({
              where: { OR: [{ code: like }, { name: like }] },
              take: 10,
              orderBy: { code: "asc" },
            })
          : [],
        can(actor, "equipment:read")
          ? prisma.equipment.findMany({
              where: {
                OR: [{ code: like }, { name: like }, { serialNumber: like }],
              },
              take: 10,
              orderBy: { code: "asc" },
            })
          : [],
        prisma.requisition.findMany({
          where: {
            OR: [{ docNo: like }, { purpose: like }],
            ...(can(actor, "requisition:read_all")
              ? {}
              : { requesterId: actor.id }),
          },
          take: 10,
          orderBy: { requestedAt: "desc" },
        }),
        can(actor, "po:read")
          ? prisma.purchaseOrder.findMany({
              where: { docNo: like },
              take: 10,
              orderBy: { orderDate: "desc" },
            })
          : [],
      ])
    : [[], [], [], []];
  const total =
    materials.length + equipment.length + requisitions.length + pos.length;

  return (
    <>
      <PageHeader
        title="ค้นหา"
        description="ค้นหาจากรหัสอุปกรณ์ รหัส/ชื่อวัสดุ และเลขที่เอกสาร"
      />
      <form
        method="get"
        role="search"
        className="card mb-5 flex gap-2 p-3 sm:p-4"
      >
        <label className="relative flex-1">
          <span className="sr-only">คำค้นหา</span>
          <Icon
            name="search"
            size={17}
            className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-muted"
          />
          <input
            name="q"
            defaultValue={q}
            autoFocus
            placeholder="พิมพ์รหัส ชื่อ หรือเลขที่เอกสาร"
            className="input h-11 pl-10 text-[15px]"
          />
        </label>
        <button className={buttonClass("primary", "md", "h-11 px-5")}>
          <Icon name="search" size={16} /> ค้นหา
        </button>
      </form>

      {!q ? (
        <div className="card">
          <EmptyState icon="search" title="พิมพ์คำที่ต้องการค้นหา" />
        </div>
      ) : total === 0 ? (
        <div className="card">
          <EmptyState
            title={`ไม่พบข้อมูลสำหรับ “${q}”`}
            description="ลองค้นหาด้วยรหัสหรือคำอื่น"
          />
        </div>
      ) : (
        <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
          <Group
            title="วัสดุ"
            items={materials.map((m) => ({
              id: m.id,
              href: `/materials/${m.id}`,
              primary: m.code,
              secondary: m.name,
            }))}
          />
          <Group
            title="อุปกรณ์"
            items={equipment.map((e) => ({
              id: e.id,
              href: `/equipment/${e.id}`,
              primary: e.code,
              secondary: e.name,
              badge: <StatusBadge map={EQUIPMENT_STATUS} value={e.status} />,
            }))}
          />
          <Group
            title="ใบเบิก"
            items={requisitions.map((r) => ({
              id: r.id,
              href: `/requisitions/${r.id}`,
              primary: r.docNo,
              secondary: `${r.purpose} · ${fmtDate(r.requestedAt)}`,
              badge: <StatusBadge map={REQUISITION_STATUS} value={r.status} />,
            }))}
          />
          <Group
            title="ใบสั่งซื้อ"
            items={pos.map((p) => ({
              id: p.id,
              href: `/purchase-orders/${p.id}`,
              primary: p.docNo,
              secondary: fmtDate(p.orderDate),
              badge: <StatusBadge map={PO_STATUS} value={p.status} />,
            }))}
          />
        </div>
      )}
    </>
  );
}

function Group({
  title,
  items,
}: {
  title: string;
  items: {
    id: string;
    href: string;
    primary: string;
    secondary: string;
    badge?: React.ReactNode;
  }[];
}) {
  if (items.length === 0) return null;
  return (
    <section className="card overflow-hidden">
      <h2 className="flex items-center gap-2 border-b border-line bg-surface/60 px-4 py-3 text-sm font-semibold">
        <span
          className="h-3.5 w-[3px] rounded-full bg-brand"
          aria-hidden="true"
        />
        {title}
        <span className="rounded-full border border-line bg-panel px-2 py-px text-[11px] font-semibold tabular-nums text-muted">
          {items.length}
        </span>
      </h2>
      <ul className="divide-y divide-line/70">
        {items.map((i) => (
          <li key={i.id}>
            <Link
              href={i.href}
              className="flex items-center justify-between gap-3 px-4 py-2.5 transition-colors hover:bg-brand-soft/50"
            >
              <span className="min-w-0">
                <span className="block font-mono text-sm text-brand">
                  {i.primary}
                </span>
                <span className="block truncate text-xs text-muted">
                  {i.secondary}
                </span>
              </span>
              {i.badge}
            </Link>
          </li>
        ))}
      </ul>
    </section>
  );
}
