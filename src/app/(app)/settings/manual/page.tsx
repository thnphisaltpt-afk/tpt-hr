import type { Metadata } from "next";
import { ManualDoc } from "@/components/manual/manual-doc";
import { MANUAL_COMPANY, MANUAL_PDF } from "@/components/manual/manual-data";
import { buttonClass } from "@/components/ui/button";
import { Icon } from "@/components/ui/icon";
import { PageHeader } from "@/components/ui/page-header";
import { TourReplayButton } from "@/components/onboarding-tour";
import { requireActor } from "@/lib/auth/current";

export const metadata: Metadata = { title: "คู่มือการใช้งาน" };

/** The full illustrated user manual, readable in the app, printable on A4 and downloadable as PDF; open to every signed-in user. */
export default async function ManualPage() {
  await requireActor();
  return (
    <>
      <PageHeader
        title="คู่มือการใช้งาน"
        description="คู่มือฉบับเต็ม อธิบายทุกเมนูทีละขั้นตอน พร้อมภาพหน้าจอ ข้อควรระวัง และวิธีแก้ปัญหา"
        actions={
          <div className="flex flex-wrap gap-2">
            <TourReplayButton />
            <a
              href={MANUAL_PDF}
              download="คู่มือการใช้งานระบบ-EquipManage.pdf"
              className={buttonClass("secondary", "sm", "h-9")}
            >
              <Icon name="download" size={15} /> ดาวน์โหลด PDF
            </a>
            <a
              href="/print/manual"
              target="_blank"
              rel="noopener"
              className={buttonClass("primary", "sm", "h-9 px-3.5")}
            >
              <Icon name="report" size={15} /> พิมพ์คู่มือ (A4)
            </a>
          </div>
        }
      />
      <div className="mx-auto max-w-[900px]">
        <ManualDoc company={MANUAL_COMPANY} logo="/manual/logo.jpg" />
      </div>
    </>
  );
}
