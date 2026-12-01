import type { Metadata } from "next";
import Link from "next/link";
import { HrFormDoc } from "@/components/hr/hr-form-doc";
import { ActionButton } from "@/components/ui/action-dialog";
import { buttonClass } from "@/components/ui/button";
import { Icon } from "@/components/ui/icon";
import { PageHeader } from "@/components/ui/page-header";
import { requireActor } from "@/lib/auth/current";
import { fmtDay } from "@/lib/format";
import { thaiDate } from "@/lib/hr-forms";
import { ymd } from "@/lib/workday";
import { getHrDocument } from "@/services/hr-forms";

export const metadata: Metadata = { title: "แบบฟอร์ม HR" };

export default async function HrFormPage({ params }: { params: Promise<{ id: string }> }) {
  const actor = await requireActor("document:write");
  const { id } = await params;
  const { doc, rendered, company, snapshot } = await getHrDocument(actor, id);
  return (
    <>
      <PageHeader
        title={`${doc.type} ${doc.docNo}`}
        description={`${doc.personName ?? ""} · ${fmtDay(doc.date)}`}
        actions={
          <>
            <Link href="/hr-forms" className={buttonClass("ghost")}><Icon name="back" size={15} /> รายการเอกสาร</Link>
            <Link href={`/print/hr-forms/${doc.id}`} className={buttonClass("primary")}><Icon name="printer" size={15} /> พิมพ์</Link>
            <ActionButton variant="ghost" spec={{ label: "ลบ", endpoint: `/api/hr-forms/${doc.id}`, method: "DELETE", title: `ลบเอกสาร ${doc.docNo}?`, description: "ลบแล้วกู้คืนไม่ได้ (ระบบยังเก็บประวัติการลบไว้)", danger: true, successTitle: "ลบแล้ว", redirectTo: "/hr-forms" }} />
          </>
        }
      />
      <div className="overflow-x-auto rounded-lg bg-surface-2 p-4"><HrFormDoc r={rendered} company={company} docNo={doc.docNo} date={snapshot.dDate ? thaiDate(snapshot.dDate) : thaiDate(ymd(doc.date))} /></div>
    </>
  );
}
