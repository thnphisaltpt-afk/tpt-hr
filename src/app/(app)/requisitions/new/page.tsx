import type { Metadata } from "next";
import Link from "next/link";
import { ColumnChart } from "@/components/charts";
import { StatusBadge } from "@/components/ui/badge";
import { Panel } from "@/components/ui/command";
import { Icon } from "@/components/ui/icon";
import { PageHeader } from "@/components/ui/page-header";
import { requireActor } from "@/lib/auth/current";
import { can } from "@/lib/authz";
import { prisma } from "@/lib/db";
import { dateTimeInput, fmtDate, fmtNumber } from "@/lib/format";
import { materialOptions } from "@/lib/options";
import { REQUISITION_STATUS } from "@/lib/status-labels";
import { tzParts } from "@/lib/time";
import { openJobOptions } from "@/services/job";
import { loanableEquipment } from "@/services/loan";
import { RequisitionForm } from "../requisition-form";

export const metadata: Metadata = { title: "สร้างใบเบิก" };

const DAY = 86_400_000;
const WEEKDAY = ["อา.", "จ.", "อ.", "พ.", "พฤ.", "ศ.", "ส."];

export default async function NewRequisitionPage({
  searchParams,
}: {
  searchParams: Promise<{ jobId?: string; copy?: string; material?: string; qty?: string }>;
}) {
  const actor = await requireActor("requisition:create");
  const { jobId, copy, material: preMaterial, qty: preQty } = await searchParams;
  const canBorrow = can(actor, "loan:create");
  const seesAll = can(actor, "requisition:read_all");
  const now = new Date();
  const [materials, equipment, jobs, recent, issues, pendingCount] =
    await Promise.all([
      materialOptions(),
      canBorrow ? loanableEquipment() : [],
      openJobOptions(),
      prisma.requisition.findMany({
        where: {
          status: { not: "DRAFT" },
          ...(seesAll ? {} : { requesterId: actor.id }),
        },
        orderBy: { requestedAt: "desc" },
        take: 5,
        include: {
          job: { select: { docNo: true } },
          items: { take: 3, include: { material: { select: { name: true } } } },
        },
      }),
      prisma.stockTransaction.findMany({
        where: {
          type: "ISSUE",
          occurredAt: { gte: new Date(now.getTime() - 7 * DAY) },
        },
        select: { occurredAt: true },
      }),
      prisma.requisition.count({
        where: {
          status: "PENDING_APPROVAL",
          ...(seesAll ? {} : { requesterId: actor.id }),
        },
      }),
    ]);
  // "ทำซ้ำใบนี้": start from an earlier requisition the user may see (materials still in use, job still open).
  const src = copy
    ? await prisma.requisition.findUnique({
        where: { id: copy },
        include: { items: true },
      })
    : null;
  const copyFrom =
    src && (seesAll || src.requesterId === actor.id)
      ? {
          docNo: src.docNo,
          purpose: src.purpose,
          note: src.note ?? "",
          jobId: jobs.some((j) => j.id === src.jobId) ? (src.jobId ?? "") : "",
          items: src.items
            .filter((i) => materials.some((m) => m.value === i.materialId))
            .map((i) => ({
              materialId: i.materialId,
              qty: i.requestedQty.toString(),
            })),
        }
      : undefined;
  const key = (d: Date) => {
    const p = tzParts(d);
    return `${p.year}-${p.month}-${p.day}`;
  };
  const week = Array.from({ length: 7 }, (_, i) => {
    const at = new Date(now.getTime() - (6 - i) * DAY);
    const k = key(at);
    const p = tzParts(at);
    const weekday = new Date(Date.UTC(p.year, p.month - 1, p.day)).getUTCDay();
    return {
      label: i === 6 ? "วันนี้" : WEEKDAY[weekday],
      fullLabel: fmtDate(at),
      value: issues.filter((t) => key(t.occurredAt) === k).length,
    };
  });
  const tab =
    "inline-flex items-center gap-2 whitespace-nowrap rounded px-3 py-1.5 text-[13px] font-medium";
  return (
    <>
      <PageHeader
        title={copyFrom ? `สร้างใบเบิก (ทำซ้ำจาก ${copyFrom.docNo})` : "สร้างใบเบิก"}
        description={
          copyFrom
            ? "คัดลอกวัตถุประสงค์ งาน และรายการวัสดุจากใบเดิมแล้ว แก้จำนวนหรือเพิ่ม/ลบรายการได้ก่อนส่ง · อุปกรณ์ที่ยืมต้องเลือกใหม่"
            : "ใบเดียวสำหรับงาน: เลือกวัสดุจากรายการทางซ้าย ยืมอุปกรณ์ แล้วส่งขออนุมัติ"
        }
        help="ยอดสต็อกเปลี่ยนได้ผ่านเอกสารเท่านั้น (รับ จ่าย คืน ตรวจนับ) การสร้างใบเบิกยังไม่ตัดสต็อกจนกว่าคลังจะจ่ายจริงหลังอนุมัติ"
      />
      <nav
        aria-label="เมนูการเบิก"
        className="scroll-thin mb-4 flex gap-1 overflow-x-auto rounded-lg border border-line bg-surface-2 p-1"
      >
        <span
          aria-current="page"
          className={`${tab} bg-panel font-semibold text-brand-ink shadow-card`}
        >
          <Icon name="plus" size={15} /> สร้างใบเบิกใหม่
        </span>
        <Link
          href="/requisitions?status=PENDING_APPROVAL"
          className={`${tab} text-muted hover:text-fg`}
        >
          <Icon name="requisition" size={15} /> รายการรออนุมัติ{" "}
          <span className="font-mono text-[11px]">{pendingCount}</span>
        </Link>
        <Link href="/materials" className={`${tab} text-muted hover:text-fg`}>
          <Icon name="materials" size={15} /> วัสดุคงเหลือ
        </Link>
        <Link
          href="/requisitions"
          className={`${tab} text-muted hover:text-fg`}
        >
          <Icon name="history" size={15} /> ใบเบิกทั้งหมด
        </Link>
      </nav>
      <RequisitionForm
        materials={materials}
        equipment={equipment}
        canBorrow={canBorrow}
        minDue={dateTimeInput(now)}
        jobs={jobs}
        defaultJobId={jobs.some((j) => j.id === jobId) ? jobId : undefined}
        copyFrom={
          copyFrom ??
          // From the command bar (v1.45): "เบิก ถุงมือ 2 โหล" opens the form with that line filled in.
          (preMaterial && materials.some((m) => m.value === preMaterial)
            ? { docNo: "", purpose: "", note: "", jobId: jobId ?? "", items: [{ materialId: preMaterial, qty: String(Number(preQty) > 0 ? Number(preQty) : 1) }] }
            : undefined)
        }
      />

      <div className="mt-4 grid gap-4 xl:grid-cols-12">
        <Panel
          className="xl:col-span-4"
          icon="activity"
          title="การจ่ายวัสดุ 7 วันล่าสุด"
          subtitle={`รวม ${fmtNumber(issues.length)} ครั้ง`}
        >
          <ColumnChart
            kind="number"
            height={190}
            ariaLabel="จำนวนครั้งที่จ่ายวัสดุ 7 วันล่าสุด"
            highlight={6}
            data={week}
          />
        </Panel>
        <Panel
          flush
          className="xl:col-span-8"
          icon="history"
          title={seesAll ? "ใบเบิกล่าสุด 5 รายการ" : "ใบเบิกล่าสุดของฉัน"}
        >
          {recent.length === 0 ? (
            <p className="px-4 py-10 text-center text-sm text-muted">
              ยังไม่มีใบเบิก
            </p>
          ) : (
            <div className="scroll-thin overflow-x-auto">
              <table className="w-full min-w-[620px] text-[13px]">
                <thead>
                  <tr className="border-b border-line bg-surface text-left text-[11.5px] font-semibold text-muted">
                    <th className="px-4 py-2">เลขที่ / วันที่</th>
                    <th className="px-3 py-2">งาน</th>
                    <th className="px-3 py-2">รายการวัสดุ</th>
                    <th className="px-4 py-2">สถานะ</th>
                  </tr>
                </thead>
                <tbody>
                  {recent.map((r) => (
                    <tr
                      key={r.id}
                      className="border-b border-line/70 last:border-0 hover:bg-surface-2"
                    >
                      <td className="whitespace-nowrap px-4 py-2">
                        <Link
                          href={`/requisitions/${r.id}`}
                          className="block font-mono text-xs font-semibold text-brand-ink hover:underline"
                        >
                          {r.docNo}
                        </Link>
                        <span className="text-[11.5px] text-muted">
                          {fmtDate(r.requestedAt)}
                        </span>
                      </td>
                      <td className="whitespace-nowrap px-3 py-2 font-mono text-xs">
                        {r.job?.docNo ?? "-"}
                      </td>
                      <td className="max-w-[20rem] truncate px-3 py-2">
                        {r.items.map((i) => i.material.name).join(", ") ||
                          r.purpose}
                      </td>
                      <td className="whitespace-nowrap px-4 py-2">
                        <StatusBadge
                          map={REQUISITION_STATUS}
                          value={r.status}
                        />
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </Panel>
      </div>
    </>
  );
}
