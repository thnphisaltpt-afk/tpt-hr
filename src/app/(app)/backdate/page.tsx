import type { Metadata } from "next";
import Link from "next/link";
import { BackdatedBadge } from "@/components/ui/backdated-badge";
import { ButtonLink } from "@/components/ui/button";
import { cn } from "@/components/ui/cn";
import { DataTable, type Column } from "@/components/ui/data-table";
import { EmptyState } from "@/components/ui/empty-state";
import { Icon } from "@/components/ui/icon";
import { PageHeader, Section } from "@/components/ui/page-header";
import { requireActor } from "@/lib/auth/current";
import { fmtDate, fmtDateTime } from "@/lib/format";
import { kindsFor, type BdKind, type BdRow } from "@/services/backdated";

export const metadata: Metadata = { title: "ลงข้อมูลย้อนหลัง" };

const withBackdate = (href: string) =>
  `${href}${href.includes("?") ? "&" : "?"}backdate=1`;

/**
 * One place to key in paper documents after the fact: pick what to backdate from a single bar, follow the steps,
 * and see every entry already made in the past (marked with the yellow "ย้อนหลัง" badge).
 */
export default async function BackdatePage({
  searchParams,
}: {
  searchParams: Promise<{ type?: string }>;
}) {
  const actor = await requireActor();
  const { type } = await searchParams;
  const kinds = kindsFor(actor);
  const done = await Promise.all(
    kinds.map(
      async (k) => [k.key, k.done ? await k.done(actor) : null] as const,
    ),
  );
  const doneBy = new Map(done);
  const picked = kinds.find((k) => k.key === type);
  const pending = picked?.pending ? await picked.pending(actor) : null;

  const all = done
    .flatMap(([key, rows]) =>
      (rows ?? []).map((r) => ({
        ...r,
        kind: kinds.find((k) => k.key === key)!.label,
      })),
    )
    .sort((a, b) => b.keyedAt.getTime() - a.keyedAt.getTime())
    .slice(0, 50);

  const total = done.reduce((n, [, rows]) => n + (rows?.length ?? 0), 0);

  const pill = (k: BdKind | null) => {
    const n = k ? (doneBy.get(k.key)?.length ?? 0) : total;
    const active = (k?.key ?? undefined) === picked?.key;
    return (
      <Link
        key={k?.key ?? "all"}
        href={k ? `/backdate?type=${k.key}` : "/backdate"}
        aria-current={active ? "page" : undefined}
        className={cn(
          "inline-flex items-center gap-2 whitespace-nowrap rounded-lg border px-3 py-1.5 text-sm font-medium transition-colors",
          active
            ? "border-brand bg-brand text-white shadow-sm"
            : "border-line bg-panel text-fg hover:border-brand/50 hover:text-brand",
        )}
      >
        {k ? (
          <Icon name={k.icon} size={15} />
        ) : (
          <Icon name="history" size={15} />
        )}
        {k ? k.label : "ทั้งหมด"}
        {n > 0 && (
          <span
            className={cn(
              "rounded-full px-1.5 text-[11px] font-bold",
              active ? "bg-white/25" : "badge-backdate",
            )}
          >
            {n}
          </span>
        )}
      </Link>
    );
  };

  const rowCols = (withKind: boolean): Column<BdRow & { kind?: string }>[] => [
    {
      header: "เลขที่",
      className: "whitespace-nowrap",
      cell: (r) => (
        <span className="inline-flex items-center gap-2">
          <span className="font-mono text-xs font-semibold text-brand-ink">
            {r.docNo}
          </span>
          <BackdatedBadge at={r.at} keyedAt={r.keyedAt} />
        </span>
      ),
    },
    ...(withKind
      ? [
          {
            header: "ประเภท",
            className: "whitespace-nowrap",
            cell: (r: BdRow & { kind?: string }) => r.kind,
          },
        ]
      : []),
    {
      header: "รายละเอียด",
      cell: (r) => <span className="line-clamp-1">{r.title}</span>,
    },
    {
      header: "เกิดขึ้นจริง",
      className: "whitespace-nowrap",
      cell: (r) => <b>{fmtDateTime(r.at)}</b>,
    },
    {
      header: "บันทึกเข้าระบบ",
      className: "whitespace-nowrap text-muted",
      hideBelow: "md",
      cell: (r) => fmtDateTime(r.keyedAt),
    },
  ];

  return (
    <>
      <PageHeader
        title="ลงข้อมูลย้อนหลัง"
        description="เลือกสิ่งที่ต้องการลงย้อนหลังจากแถบด้านล่าง ระบบจะพาไปที่แบบฟอร์มและชี้ช่องวันที่ให้ — รายการที่ลงย้อนหลังมีป้ายสีเหลือง “ย้อนหลัง” ทุกหน้า"
        help={
          <ul className="list-disc space-y-1 pl-4">
            <li>ห้ามลงวันที่ในอนาคต</li>
            <li>ขั้นถัดไปต้องไม่ก่อนขั้นก่อนหน้า เช่น วันจ่ายต้องไม่ก่อนวันขอเบิก</li>
            <li>
              การจ่าย คืน และรับสินค้า ต้องไม่ก่อนการเคลื่อนไหวล่าสุดของวัสดุนั้น
              ลงหลายใบให้เรียงจากเก่าไปใหม่
            </li>
          </ul>
        }
      />

      <nav
        aria-label="ประเภทที่ลงย้อนหลังได้"
        className="card mb-5 space-y-3 p-3 sm:p-4"
      >
        <div className="flex flex-wrap items-center gap-2">{pill(null)}</div>
        <div>
          <p className="mb-1.5 text-xs font-semibold text-muted">
            สร้างเอกสารย้อนหลัง
          </p>
          <div className="flex flex-wrap gap-2">
            {kinds.filter((k) => k.group === "new").map(pill)}
          </div>
        </div>
        <div>
          <p className="mb-1.5 text-xs font-semibold text-muted">
            บันทึกขั้นตอนย้อนหลัง (เอกสารที่มีอยู่แล้ว)
          </p>
          <div className="flex flex-wrap gap-2">
            {kinds.filter((k) => k.group === "step").map(pill)}
          </div>
        </div>
      </nav>

      {!picked ? (
        <Section
          title="รายการที่ลงย้อนหลังล่าสุด (ทุกประเภท · 50 รายการล่าสุด)"
          count={total}
          flush
        >
          <DataTable
            flush
            columns={rowCols(true)}
            rows={all}
            rowKey={(r) => r.kind + r.id}
            rowHref={(r) => r.href}
            empty={
              <EmptyState
                title="ยังไม่มีรายการที่ลงย้อนหลัง"
                description="เลือกประเภทจากแถบด้านบนเพื่อเริ่มลงข้อมูลย้อนหลัง"
                icon="history"
              />
            }
          />
        </Section>
      ) : (
        <div className="space-y-5">
          <section className="card p-4 sm:p-5">
            <div className="flex flex-col gap-4 md:flex-row md:items-start md:justify-between">
              <div className="min-w-0">
                <h2 className="flex items-center gap-2 text-lg font-semibold">
                  <Icon name={picked.icon} size={18} /> ลง{picked.label}ย้อนหลัง
                </h2>
                <p className="mt-1 text-sm text-muted">
                  ช่องที่ใช้ลงวันที่จริง:{" "}
                  <span className="rounded bg-[#fde047] px-1.5 py-0.5 font-semibold text-[#713f12]">
                    {picked.field}
                  </span>
                </p>
                <ol className="mt-3 list-decimal space-y-1 pl-5 text-sm">
                  {picked.how.map((h) => (
                    <li key={h}>{h}</li>
                  ))}
                </ol>
              </div>
              {picked.create && (
                <ButtonLink
                  href={withBackdate(picked.create.href)}
                  className="shrink-0"
                >
                  <Icon name="plus" size={15} /> {picked.create.label}
                </ButtonLink>
              )}
            </div>
          </section>

          {pending && (
            <Section title={`รอ${picked.label}`} count={pending.length} flush>
              <DataTable
                flush
                columns={[
                  {
                    header: "เลขที่",
                    className:
                      "whitespace-nowrap font-mono text-xs font-semibold text-brand-ink",
                    cell: (r) => r.docNo,
                  },
                  {
                    header: "รายละเอียด",
                    cell: (r) => (
                      <span className="line-clamp-1">{r.title}</span>
                    ),
                  },
                  {
                    header: "วันที่เอกสาร",
                    className: "whitespace-nowrap",
                    hideBelow: "md",
                    cell: (r) => fmtDate(r.at),
                  },
                  {
                    header: "จัดการ",
                    cell: (r) => (
                      <Link
                        href={withBackdate(r.href)}
                        className="relative z-10 whitespace-nowrap font-medium text-brand hover:underline"
                      >
                        {picked.pendingAction ?? "เปิด"} →
                      </Link>
                    ),
                  },
                ]}
                rows={pending}
                rowKey={(r) => r.id}
                rowHref={(r) => withBackdate(r.href)}
                empty={
                  <EmptyState
                    title={`ไม่มีเอกสารที่รอ${picked.label}`}
                    icon={picked.icon}
                  />
                }
              />
            </Section>
          )}

          {picked.done && (
            <Section
              title={`${picked.label}ที่ลงย้อนหลังแล้ว`}
              count={doneBy.get(picked.key)?.length ?? 0}
              flush
            >
              <DataTable
                flush
                columns={rowCols(false)}
                rows={doneBy.get(picked.key) ?? []}
                rowKey={(r) => r.id}
                rowHref={(r) => r.href}
                empty={
                  <EmptyState title="ยังไม่มีรายการที่ลงย้อนหลัง" icon="history" />
                }
              />
            </Section>
          )}
        </div>
      )}
    </>
  );
}
