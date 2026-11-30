import type { Metadata } from "next";
import Link from "next/link";
import { Badge } from "@/components/ui/badge";
import { buttonClass } from "@/components/ui/button";
import { Icon } from "@/components/ui/icon";
import { PageHeader } from "@/components/ui/page-header";
import { requireActor } from "@/lib/auth/current";
import { can } from "@/lib/authz";
import { bangkokNow } from "@/lib/clock";
import { prisma } from "@/lib/db";
import { fmtDateTime, fmtNumber } from "@/lib/format";
import { masterOptions } from "@/lib/options";
import { dayOf } from "@/lib/workday";
import { listDevices } from "@/services/scan";
import { Devices } from "./devices";
import { LiveRefresh } from "./live-refresh";

export const metadata: Metadata = { title: "สแกน QR ลงเวลา" };

/**
 * QR scanning, HR side: today's scans from every device as they come in (left, the thing to watch), and the
 * scanner devices (right) for those who manage them.
 */
export default async function ScanPage() {
  const actor = await requireActor("time:read_all");
  const today = dayOf(bangkokNow().date);
  const manage = can(actor, "time:devices");
  const [scans, devices, opts] = await Promise.all([
    prisma.timeLog.findMany({
      where: { workDate: today, method: { in: ["QR", "QR_SET_TIME"] } },
      orderBy: [{ scannedAt: "desc" }, { createdAt: "desc" }],
      take: 60,
      include: { employee: { select: { id: true, code: true, fullName: true } }, device: { select: { name: true } } },
    }),
    manage ? listDevices(actor) : [],
    masterOptions(),
  ]);

  return (
    <>
      <LiveRefresh />
      <PageHeader
        title="สแกน QR ลงเวลา"
        description="พนักงานสแกนบัตรที่เครื่องหน้าทางเข้า เวลาเข้าเครื่องหลักทันทีจากทุกเครื่อง"
        actions={
          <Link href="/print/badges" target="_blank" className={buttonClass("secondary")}>
            <Icon name="printer" size={16} /> พิมพ์บัตรทุกคน
          </Link>
        }
      />
      <div className="grid gap-5 xl:grid-cols-[minmax(0,1.4fr)_minmax(0,1fr)]">
        <section className="card spot overflow-hidden" aria-labelledby="scan-h">
          <header className="flex items-center justify-between border-b border-line px-4 py-3">
            <h2 id="scan-h" className="text-[15px] font-semibold">
              สแกนวันนี้ <span className="text-muted">· {fmtNumber(scans.length)} ครั้ง</span>
            </h2>
            <span className="flex items-center gap-1.5 text-xs text-muted">
              <span className="h-2 w-2 animate-pulse rounded-full bg-success" aria-hidden="true" /> อัปเดตทุก 10 วินาที
            </span>
          </header>
          {scans.length === 0 ? (
            <p className="px-4 py-10 text-center text-sm text-muted">ยังไม่มีการสแกนวันนี้</p>
          ) : (
            <ul className="divide-y divide-line">
              {scans.map((s) => (
                <li key={s.id} className="flex items-center gap-3 px-4 py-2.5 text-sm">
                  <span className={`w-14 shrink-0 font-mono text-[15px] font-semibold tabular-nums ${s.kind === "IN" ? "text-[rgb(var(--success-ink))]" : "text-brand-ink"}`}>{s.time}</span>
                  <span className="min-w-0 flex-1">
                    <Link href={`/employees/${s.employee.id}`} className="font-medium hover:text-brand">
                      {s.employee.fullName}
                    </Link>
                    <span className="block text-xs text-muted">
                      {s.employee.code} · {s.device?.name ?? "เครื่องสแกน"}
                    </span>
                  </span>
                  <Badge tone={s.kind === "IN" ? "success" : "info"}>{s.kind === "IN" ? "เข้า" : "ออก"}</Badge>
                  {s.status !== "ปกติ" && <Badge tone="warning">{s.status}</Badge>}
                </li>
              ))}
            </ul>
          )}
        </section>
        <div className="min-w-0 space-y-4">
          {manage && (
            <Devices
              sites={opts.sites}
              rows={devices.map((d) => ({
                id: d.id,
                name: d.name,
                site: d.site.name,
                isActive: d.isActive,
                lastSeen: d.lastSeenAt ? fmtDateTime(d.lastSeenAt) : null,
                skewMin: d.clockSkewS == null ? null : Math.round(d.clockSkewS / 60),
                scans: d._count.timeLogs,
              }))}
            />
          )}
          <section className="card p-5 text-sm">
            <h2 className="text-[15px] font-semibold">วิธีสแกน</h2>
            <ol className="mt-2 list-decimal space-y-1.5 pl-5 text-muted">
              <li>ลงทะเบียนเครื่อง แล้วเปิดลิงก์ที่ได้บนแท็บเล็ต/คอมที่ทางเข้า</li>
              <li>เครื่องที่เปิดผ่าน https ใช้กล้องสแกนสดได้ เครื่องที่เปิดผ่าน http ใช้ปุ่ม “ถ่ายรูป QR” หรือเครื่องยิง QR แบบ USB</li>
              <li>บัตรเดิมจากระบบเก่าใช้ได้ทันที บัตรหายให้กด “ออก QR ใหม่” ในแฟ้มพนักงาน</li>
            </ol>
          </section>
        </div>
      </div>
    </>
  );
}
