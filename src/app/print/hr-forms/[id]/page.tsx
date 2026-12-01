import type { Metadata } from "next";
import { HrFormDoc } from "@/components/hr/hr-form-doc";
import { PrintToolbar } from "@/components/ui/print-button";
import { requireActor } from "@/lib/auth/current";
import { thaiDate } from "@/lib/hr-forms";
import { ymd } from "@/lib/workday";
import { getHrDocument } from "@/services/hr-forms";

export const metadata: Metadata = { title: "พิมพ์แบบฟอร์ม HR" };

export default async function PrintHrForm({ params }: { params: Promise<{ id: string }> }) {
  const actor = await requireActor("document:write");
  const { id } = await params;
  const { doc, rendered, company, snapshot } = await getHrDocument(actor, id);
  return (
    <main className="min-h-screen bg-white">
      <PrintToolbar backHref={`/hr-forms/${id}`} />
      <style>{`@page { size: A4; margin: 15mm; }`}</style>
      <HrFormDoc r={rendered} company={company} docNo={doc.docNo} date={snapshot.dDate ? thaiDate(snapshot.dDate) : thaiDate(ymd(doc.date))} />
    </main>
  );
}
