import type { Metadata } from "next";
import Link from "next/link";
import { buttonClass } from "@/components/ui/button";
import { Icon } from "@/components/ui/icon";
import { PageHeader } from "@/components/ui/page-header";
import { requireActor } from "@/lib/auth/current";
import { prisma } from "@/lib/db";
import { fmtDay, fmtNumber } from "@/lib/format";
import { todayDate } from "@/lib/workday";
import { todayTasks } from "@/services/today";

export const metadata: Metadata = { title: "งานของฉัน" };

/** Short action word for each kind of task, shown on its button. */
const ACTION: Record<string, string> = {
  "missing-out": "ลงเวลาออก",
  "training-expired": "ดูรายการ",
  "ot-pending": "อนุมัติ",
  "leave-pending": "อนุมัติ",
  signup: "อนุมัติ",
  "not-in": "ดูรายชื่อ",
  "training-soon": "ดูรายการ",
  "device-clock": "ดูเครื่อง",
};

const REQ_STATE: Record<string, { label: string; tone: string }> = {
  PENDING: { label: "รออนุมัติ", tone: "bg-warning/15 text-[rgb(var(--warning-ink))]" },
  APPROVED: { label: "อนุมัติแล้ว", tone: "bg-success/10 text-[rgb(var(--success-ink))]" },
  REJECTED: { label: "ไม่อนุมัติ", tone: "bg-danger/10 text-danger" },
  CANCELLED: { label: "ยกเลิก", tone: "bg-surface-2 text-muted" },
};

/**
 * งานของฉัน: the home page for everyone. Read top-left to right first (F-pattern): today's own clock-in status, then
 * the work waiting for this person, most urgent first, each with the button that does it; then what they asked for.
 */
export default async function MyWorkPage() {
  const actor = await requireActor();
  const today = todayDate();
  const me = await prisma.employee.findUnique({ where: { userId: actor.id }, select: { id: true, code: true, fullName: true } });
  const since = new Date(Date.now() - 30 * 86_400_000);
  const [tasks, myLogs, ots, leaves] = await Promise.all([
    todayTasks(actor),
    me ? prisma.timeLog.findMany({ where: { employeeId: me.id, workDate: today }, orderBy: { time: "asc" }, select: { kind: true, time: true, status: true } }) : [],
    me ? prisma.otRequest.findMany({ where: { employeeId: me.id, OR: [{ status: "PENDING" }, { updatedAt: { gte: since } }] }, orderBy: { workDate: "desc" }, take: 6 }) : [],
    me ? prisma.leaveRecord.findMany({ where: { employeeId: me.id, OR: [{ status: "PENDING" }, { updatedAt: { gte: since } }] }, orderBy: { fromDate: "desc" }, take: 6 }) : [],
  ]);
  const clockIn = myLogs.find((l) => l.kind === "IN");
  const clockOut = myLogs.find((l) => l.kind === "OUT");
  const mine = [
    ...ots.map((o) => ({ key: o.id, href: `/ot/${o.id}`, doc: o.docNo ?? "OT", title: `OT ${o.startTime}–${o.endTime} (${fmtNumber(o.hours)} ชม.)`, when: fmtDay(o.workDate), state: o.status })),
    ...leaves.map((l) => ({ key: l.id, href: `/leave/${l.id}`, doc: l.docNo ?? "ลา", title: `${l.type} ${fmtNumber(l.days)} วัน`, when: fmtDay(l.fromDate), state: l.status })),
  ];
  const urgent = tasks.filter((t) => t.urgent).length;

  return (
    <>
      <PageHeader
        title={`งานของฉัน${tasks.length ? ` · ${tasks.length}` : ""}`}
        description="เรื่องที่รอคุณ เรียงจากเร่งด่วนที่สุด กดปุ่มท้ายบรรทัดเพื่อทำต่อได้ทันที"
        actions={
          <>
            <Link href="/leave/new" className={buttonClass("secondary")}>
              <Icon name="leave" size={16} /> แจ้งลา
            </Link>
            <Link href="/ot/new" className={buttonClass("secondary")}>
              <Icon name="timer" size={16} /> ขอ OT
            </Link>
          </>
        }
      />
      {me && (
        <section aria-label="เวลาทำงานของฉันวันนี้" className="card mb-6 flex flex-wrap items-center gap-x-8 gap-y-3 px-5 py-4">
          <div className="min-w-0">
            <p className="text-xs text-muted">วันนี้ · {fmtDay(today)}</p>
            <p className="truncate font-semibold">{me.fullName} <span className="font-mono text-xs font-normal text-muted">{me.code}</span></p>
          </div>
          <div>
            <p className="text-xs text-muted">เข้างาน</p>
            <p className={`text-xl font-semibold tabular-nums ${clockIn ? "" : "text-muted"}`}>{clockIn?.time ?? "--:--"}</p>
          </div>
          <div>
            <p className="text-xs text-muted">ออกงาน</p>
            <p className={`text-xl font-semibold tabular-nums ${clockOut ? "" : "text-muted"}`}>{clockOut?.time ?? "--:--"}</p>
          </div>
          {clockIn && <span className="rounded-full bg-brand-soft px-2.5 py-0.5 text-xs font-semibold text-brand-ink">{clockIn.status}</span>}
          <Link href="/time" className={buttonClass(clockOut ? "secondary" : "primary", "md", "ml-auto")}>
            <Icon name="pin" size={16} /> {clockIn ? (clockOut ? "ดูเวลาทำงาน" : "ลงเวลาออกงาน") : "ลงเวลาเข้างาน"}
          </Link>
        </section>
      )}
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
            <div className="card p-5 text-sm text-muted">ไม่มีคำขอ OT หรือใบลาของคุณใน 30 วันที่ผ่านมา</div>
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
                    <span className={`shrink-0 rounded-full px-2 py-0.5 text-xs font-semibold ${REQ_STATE[m.state]?.tone ?? ""}`}>{REQ_STATE[m.state]?.label ?? m.state}</span>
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
