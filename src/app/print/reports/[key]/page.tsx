import type { Metadata } from "next";
import { ReportTable } from "@/components/hr/report-table";
import { PrintToolbar } from "@/components/ui/print-button";
import { requireActor } from "@/lib/auth/current";
import { prisma } from "@/lib/db";
import { runReport } from "@/services/reports";

export const metadata: Metadata = { title: "พิมพ์รายงาน" };

export default async function PrintReport({ params, searchParams }: { params: Promise<{ key: string }>; searchParams: Promise<{ month?: string; year?: string }> }) {
  const actor = await requireActor("report:read");
  const [{ key }, sp] = await Promise.all([params, searchParams]);
  const [r, company] = await Promise.all([runReport(actor, key, { month: sp.month, year: Number(sp.year) || undefined }), prisma.companySetting.findUnique({ where: { id: 1 } })]);
  const wide = r.columns.length > 7;
  const printed = new Date().toLocaleString("th-TH", { dateStyle: "medium", timeStyle: "short", timeZone: "Asia/Bangkok" });
  return (
    <main className="min-h-screen bg-white text-black">
      <PrintToolbar backHref={`/reports?r=${key}${sp.month ? `&month=${sp.month}` : sp.year ? `&year=${sp.year}` : ""}`} />
      <style>{`@page { size: A4 ${wide ? "landscape" : "portrait"}; margin: 10mm; } thead { display: table-header-group; } tr { break-inside: avoid; }`}</style>
      <div className="mx-auto p-4 print:p-0">
        <header className="mb-3 text-center">
          <p className="text-[13pt] font-bold">{company?.name ?? "บริษัท"}</p>
          <p className="text-[12pt] font-semibold">{r.title}</p>
          <p className="text-[10pt]">{r.subtitle}</p>
        </header>
        <ReportTable r={r} print />
        <p className="mt-2 flex justify-between text-[8.5pt] text-slate-600"><span>{r.note ?? ""}</span><span>พิมพ์เมื่อ {printed}</span></p>
      </div>
    </main>
  );
}
