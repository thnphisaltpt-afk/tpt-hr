import type { ReactNode } from "react";
import { PrintToolbar } from "@/components/ui/print-button";
import { prisma } from "@/lib/db";
import { fmtDateTime } from "@/lib/format";
import { companyHeaderLines } from "@/services/settings";

/** A CSS string literal for @page margin boxes. */
const cssText = (s: string) => `"${s.replace(/\\/g, "\\\\").replace(/"/g, '\\"').replace(/[\r\n]+/g, " ")}"`;

/**
 * Page set-up shared by every printout (v1.52): A4 portrait, the same margins, and a running footer with the document
 * name on the left and "หน้า n / N" on the right of every sheet.
 */
export function PrintPageStyle({ footer }: { footer: string }) {
  return (
    <style>{`@media print { @page { size: A4 portrait; margin: 13mm 12mm 15mm;
  @bottom-left { content: ${cssText(footer)}; font: 7.5pt var(--font-sans), sans-serif; color: #555; vertical-align: top; padding-top: 3mm; }
  @bottom-right { content: "หน้า " counter(page) " / " counter(pages); font: 7.5pt var(--font-sans), sans-serif; color: #555; vertical-align: top; padding-top: 3mm; }
} }`}</style>
  );
}

/**
 * A4 portrait printable document (SRS 12.6; layout v1.52): company and document header, content, then optional
 * signature lines. Rendered outside the app shell, so no sidebar or menu can end up on paper; the toolbar is hidden
 * when printing. On screen the sheet previews at A4 width. Save as PDF via the print dialog.
 *
 * Type scale on paper: document title 19px · section titles 13.5px · body and info 12.5px · tables 11.5px ·
 * notes 10.5px · running footer 7.5pt. Numbers use tabular figures so columns line up.
 */
export async function PrintDocument({
  title,
  subtitle,
  preparedBy,
  backHref,
  signatures = ["ผู้จัดทำรายงาน", "ผู้ตรวจสอบ", "ผู้อนุมัติ"],
  footerLabel,
  batch,
  children,
}: {
  title: string;
  subtitle?: ReactNode;
  preparedBy: string;
  backHref: string;
  signatures?: string[];
  /** Text for the running footer (defaults to the title); e.g. the title with the document number. */
  footerLabel?: string;
  /** Part of a batch printout (พิมพ์หลายใบ): the sheet only, starting a new page; the batch page has the toolbar. */
  batch?: boolean;
  children: ReactNode;
}) {
  const company = await prisma.companySetting.findUnique({ where: { id: 1 } });
  const sheet = (
    <article className="print-sheet mx-auto w-full max-w-[210mm] bg-white px-[12mm] py-[13mm] text-[12.5px] leading-[1.55] text-black shadow-lg print:max-w-none print:p-0 print:shadow-none">
      <header className="mb-5 flex items-stretch gap-4 border-b-[2.5px] border-black pb-3">
        {company?.logoId && (
          // eslint-disable-next-line @next/next/no-img-element
          <img src={`/api/attachments/${company.logoId}`} alt="" className="h-[15mm] w-[15mm] shrink-0 self-center object-contain" />
        )}
        <div className="min-w-0 flex-1">
          <p className="text-[14.5px] font-bold leading-tight">{company?.name ?? "ระบบ HR TPT"}</p>
          {company &&
            companyHeaderLines(company).map((line) => (
              <p key={line} className="text-[10.5px] leading-snug text-gray-700">
                {line}
              </p>
            ))}
        </div>
        <div className="flex max-w-[58%] flex-col items-end text-right">
          <h1 className="text-[19px] font-bold leading-tight">{title}</h1>
          {subtitle && <div className="mt-0.5 text-[12px] leading-snug">{subtitle}</div>}
          <p className="mt-auto pt-1 text-[10px] text-gray-600">
            ออกเอกสารเมื่อ {fmtDateTime(new Date())} · ผู้จัดทำ {preparedBy}
          </p>
        </div>
      </header>
      {children}
      {company?.reportFooter && <p className="mt-6 text-[10.5px] text-gray-700">{company.reportFooter}</p>}
      {signatures.length > 0 && (
        <footer
          className="mt-10 grid break-inside-avoid gap-x-6 gap-y-8 text-center text-[11.5px]"
          style={{ gridTemplateColumns: `repeat(${Math.min(signatures.length, 4)}, minmax(0, 1fr))` }}
        >
          {signatures.map((s) => (
            <div key={s}>
              <div className="mb-1.5 h-12 border-b border-dotted border-black" />
              <p className="font-semibold">{s}</p>
              <p className="mt-0.5 text-[10.5px] text-gray-700">( ........................................ )</p>
              <p className="mt-0.5 text-[10.5px] text-gray-700">วันที่ ......../......../........</p>
            </div>
          ))}
        </footer>
      )}
    </article>
  );
  // every sheet but the last starts a new page after it (no blank page at the end)
  if (batch) return <div className="mb-6 print:mb-0 [&:not(:last-child)]:break-after-page">{sheet}</div>;
  return (
    <div className="min-h-screen bg-surface px-4 py-6 print:bg-white print:p-0">
      <PrintPageStyle footer={`${company?.name ?? "ระบบ HR TPT"} · ${footerLabel ?? title}`} />
      <div className="mx-auto max-w-[210mm]">
        <PrintToolbar backHref={backHref} />
        {sheet}
      </div>
    </div>
  );
}
