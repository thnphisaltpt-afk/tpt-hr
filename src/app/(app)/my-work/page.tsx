import type { Metadata } from "next";
import Link from "next/link";
import { buttonClass } from "@/components/ui/button";
import { Icon } from "@/components/ui/icon";
import { PageHeader } from "@/components/ui/page-header";
import { requireActor } from "@/lib/auth/current";
import { prisma } from "@/lib/db";
import { fmtDateTime, fmtNumber } from "@/lib/format";
import { LOAN_STATUS, MAINTENANCE_STATUS, REQUISITION_STATUS } from "@/lib/status-labels";
import { todayTasks } from "@/services/today";

export const metadata: Metadata = { title: "งานของฉัน" };

/** Short action word for each kind of task, shown on its button. */
const ACTION: Record<string, string> = {
  "loan-overdue": "รับคืน",
  "loan-mine": "ดูรายการ",
  "pm-late": "เปิดใบงาน",
  "vehicle-late": "ดูรถ",
  "req-approve": "อนุมัติ",
  "req-issue": "จ่ายของ",
  "po-approve": "อนุมัติ",
  "po-receive": "รับสินค้า",
  "mt-approve": "อนุมัติ",
  "mt-open": "ดูงานซ่อม",
  "pm-soon": "ดูรายการ",
  "warranty": "ดูรายการ",
  "low-stock": "สั่งซื้อ",
  returns: "ตรวจรับ",
  stocktakes: "อนุมัติ",
  "vehicle-soon": "ดูรถ",
};

/**
 * งานของฉัน (v1.42, phase 1 of the v2 structure): the home page for everyone. Work waiting for this person from every
 * module, most urgent first, each with the button that does it; then what this person asked for and where it stands.
 */
export default async function MyWorkPage() {
  const actor = await requireActor();
  const OPEN_REQ = ["DRAFT", "PENDING_APPROVAL", "APPROVED", "PARTIALLY_ISSUED"] as const;
  const [tasks, reqs, loans, repairs] = await Promise.all([
    todayTasks(actor),
    prisma.requisition.findMany({
      where: { requesterId: actor.id, status: { in: [...OPEN_REQ] } },
      orderBy: { requestedAt: "desc" },
      take: 8,
      select: { id: true, docNo: true, purpose: true, status: true, requestedAt: true },
    }),
    prisma.loan.findMany({
      where: { borrowerId: actor.id, status: { in: ["ON_LOAN", "PARTIALLY_RETURNED"] }, items: { some: {} } },
      orderBy: { dueAt: "asc" },
      take: 8,
      select: { id: true, docNo: true, dueAt: true, status: true, requisition: { select: { id: true } }, items: { select: { equipment: { select: { name: true } } } } },
    }),
    prisma.maintenanceOrder.findMany({
      where: { reporterId: actor.id, status: { in: ["NEW", "INSPECTING", "PENDING_APPROVAL", "IN_PROGRESS", "WAITING_PARTS"] } },
      orderBy: { reportedAt: "desc" },
      take: 8,
      select: { id: true, docNo: true, symptom: true, status: true, reportedAt: true },
    }),
  ]);
  const now = Date.now();
  const mine = [
    ...reqs.map((r) => ({ key: r.id, href: `/requisitions/${r.id}`, doc: r.docNo, title: r.purpose, state: REQUISITION_STATUS[r.status]?.label ?? r.status, when: fmtDateTime(r.requestedAt), late: false })),
    ...loans.map((l) => ({
      key: l.id,
      href: l.requisition ? `/requisitions/${l.requisition.id}` : `/loans/${l.id}`,
      doc: l.docNo,
      title: `ยืม ${l.items.map((i) => i.equipment.name).slice(0, 2).join(", ")}${l.items.length > 2 ? ` และอีก ${l.items.length - 2}` : ""}`,
      state: l.dueAt.getTime() < now ? "เกินกำหนดคืน" : (LOAN_STATUS[l.status]?.label ?? l.status),
      when: `คืนภายใน ${fmtDateTime(l.dueAt)}`,
      late: l.dueAt.getTime() < now,
    })),
    ...repairs.map((m) => ({ key: m.id, href: `/maintenance/${m.id}`, doc: m.docNo, title: m.symptom, state: MAINTENANCE_STATUS[m.status]?.label ?? m.status, when: fmtDateTime(m.reportedAt), late: false })),
  ];
  const urgent = tasks.filter((t) => t.urgent).length;

  return (
    <>
      <PageHeader
        title={`งานของฉัน${tasks.length ? ` · ${tasks.length}` : ""}`}
        description="งานที่รอคุณจากทุกเมนู เรียงจากเร่งด่วนที่สุด กดปุ่มท้ายบรรทัดเพื่อทำงานนั้นได้ทันที"
        actions={
          <>
            <Link href="/requisitions/new" className={buttonClass("secondary")}>
              <Icon name="plus" size={16} /> เบิกของ
            </Link>
            <Link href="/maintenance/new" className={buttonClass("secondary")}>
              <Icon name="maintenance" size={16} /> แจ้งซ่อม
            </Link>
          </>
        }
      />
      <div className="grid gap-6 xl:grid-cols-[minmax(0,1.6fr)_minmax(0,1fr)]">
        <section aria-labelledby="todo" className="min-w-0">
          <h2 id="todo" className="mb-2 flex items-baseline gap-2 text-[15px] font-semibold">
            ต้องทำ
            {urgent > 0 && <span className="text-xs font-semibold text-danger">เร่งด่วน {urgent} เรื่อง</span>}
          </h2>
          {tasks.length === 0 ? (
            <div className="card flex items-center gap-3 p-5 text-sm text-muted">
              <Icon name="check" size={20} className="text-success" /> ไม่มีงานค้างสำหรับคุณตอนนี้
            </div>
          ) : (
            <ul className="card divide-y divide-line overflow-hidden">
              {tasks.map((t) => (
                <li key={t.key} className="flex items-center gap-3 px-4 py-3">
                  <span className={`w-1 self-stretch rounded-full ${t.urgent ? "bg-danger" : "bg-brand/50"}`} aria-hidden="true" />
                  <span className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-lg ${t.urgent ? "bg-danger/10 text-danger" : "bg-brand-soft text-brand"}`} aria-hidden="true">
                    <Icon name={t.icon} size={17} />
                  </span>
                  <span className="min-w-0 flex-1">
                    <span className="block font-medium">{t.label}</span>
                    {t.urgent && <span className="text-xs text-danger">เลยกำหนดแล้ว</span>}
                  </span>
                  <span className={`shrink-0 text-right tabular-nums ${t.urgent ? "text-danger" : ""}`}>
                    <b className="text-[16px]">{fmtNumber(t.count)}</b> <span className="text-xs text-muted">{t.unit}</span>
                  </span>
                  <Link href={t.href} className={buttonClass(t.urgent ? "primary" : "secondary", "sm", "shrink-0")}>
                    {ACTION[t.key] ?? "เปิด"}
                  </Link>
                </li>
              ))}
            </ul>
          )}
        </section>
        <section aria-labelledby="mine" className="min-w-0">
          <h2 id="mine" className="mb-2 text-[15px] font-semibold">ที่ฉันขอไว้</h2>
          {mine.length === 0 ? (
            <div className="card p-5 text-sm text-muted">ไม่มีใบเบิก การยืม หรือการแจ้งซ่อมของคุณที่ยังไม่ปิด</div>
          ) : (
            <ul className="card divide-y divide-line overflow-hidden">
              {mine.map((m) => (
                <li key={m.key}>
                  <Link href={m.href} className="flex items-start gap-3 px-4 py-3 hover:bg-surface-2">
                    <span className="min-w-0 flex-1">
                      <span className="block truncate text-sm font-medium">{m.title}</span>
                      <span className="block text-xs text-muted">
                        <span className="font-mono">{m.doc}</span> · {m.when}
                      </span>
                    </span>
                    <span className={`shrink-0 rounded-full px-2 py-0.5 text-xs font-semibold ${m.late ? "bg-danger/10 text-danger" : "bg-brand-soft text-brand-ink"}`}>{m.state}</span>
                  </Link>
                </li>
              ))}
            </ul>
          )}
        </section>
      </div>
    </>
  );
}
