import type { Metadata } from "next";
import { Badge } from "@/components/ui/badge";
import { PageHeader } from "@/components/ui/page-header";
import { requireActor } from "@/lib/auth/current";
import { fmtDay } from "@/lib/format";
import { APP_VERSION, RELEASES } from "@/lib/version";

export const metadata: Metadata = { title: "ประวัติการอัปเดต" };

/** Every release from the first build to now, newest first. Open to every signed-in user. */
export default async function ChangelogPage() {
  await requireActor();
  const live = RELEASES.filter((r) => !r.version.startsWith("0."));
  return (
    <>
      <PageHeader
        title="ประวัติการอัปเดต"
        description={`เวอร์ชันปัจจุบัน v${APP_VERSION} · อัปเดตหลังเริ่มใช้งานจริง ${live.length - 1} ครั้ง (ตั้งแต่ v1.0 วันที่ ${fmtDay(new Date(live[live.length - 1].date))}) · v0.x คือช่วงสร้างระบบก่อนใช้งานจริง`}
      />
      <ol className="relative ml-2 border-l-2 border-line pl-6">
        {RELEASES.map((r, i) => (
          <li key={r.version} className="relative mb-5 last:mb-0">
            <span
              className={`absolute -left-[33px] top-3 h-4 w-4 rounded-full border-2 ${i === 0 ? "border-brand bg-brand" : r.version === "1.0" ? "border-success bg-success" : "border-line bg-surface"}`}
              aria-hidden="true"
            />
            <section className="rounded-xl border border-line bg-surface p-4">
              <header className="mb-2 flex flex-wrap items-center gap-x-3 gap-y-1">
                <span className="font-mono text-base font-bold">
                  v{r.version}
                </span>
                <h2 className="text-[15px] font-semibold">{r.title}</h2>
                <span className="text-xs text-muted">
                  {fmtDay(new Date(r.date))}
                </span>
                {i === 0 && <Badge tone="brand">ปัจจุบัน</Badge>}
                {r.version === "1.0" && (
                  <Badge tone="success">เริ่มใช้งานจริง</Badge>
                )}
                {r.version.startsWith("0.") && <Badge>ช่วงสร้างระบบ</Badge>}
                {r.db && <Badge tone="info">ปรับฐานข้อมูล</Badge>}
              </header>
              <ul className="list-disc space-y-1 pl-5 text-sm text-fg/85">
                {r.items.map((t) => (
                  <li key={t}>{t}</li>
                ))}
              </ul>
            </section>
          </li>
        ))}
      </ol>
    </>
  );
}
