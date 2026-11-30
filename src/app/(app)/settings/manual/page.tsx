import type { Metadata } from "next";
import { EmptyState } from "@/components/ui/empty-state";
import { PageHeader } from "@/components/ui/page-header";
import { TourReplayButton } from "@/components/onboarding-tour";
import { requireActor } from "@/lib/auth/current";

export const metadata: Metadata = { title: "คู่มือการใช้งาน" };

/** The illustrated HR manual is written once the screens are final (plan P9); until then this page says so. */
export default async function ManualPage() {
  await requireActor();
  return (
    <>
      <PageHeader title="คู่มือการใช้งาน" description="คู่มือทุกเมนูทีละขั้นตอน พร้อมภาพหน้าจอ" actions={<TourReplayButton />} />
      <div className="card">
        <EmptyState
          icon="book"
          title="คู่มือระบบใหม่กำลังจัดทำ"
          description="คู่มือฉบับใหม่จะออกพร้อมกับหน้าจอครบทุกเมนู ระหว่างนี้กด “ดูทัวร์แนะนำ” เพื่อดูจุดสำคัญของระบบ หรือสอบถามฝ่ายบุคคล"
        />
      </div>
    </>
  );
}
