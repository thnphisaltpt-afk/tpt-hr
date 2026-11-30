import type { Metadata } from "next";
import QRCode from "qrcode";
import { PrintToolbar } from "@/components/ui/print-button";
import { requireActor } from "@/lib/auth/current";
import { prisma } from "@/lib/db";
import { badgePayload, nameInitial } from "@/lib/attendance";

export const metadata: Metadata = { title: "พิมพ์บัตรพนักงาน" };

/**
 * Employee badges on A4, 8 per sheet (credit-card size, 85.6 × 54 mm), cut along the lines.
 * ?ids=a,b,c for chosen people, or all current employees. The QR holds the badge secret: HR only.
 */
export default async function BadgesPrint({ searchParams }: { searchParams: Promise<{ ids?: string }> }) {
  await requireActor("employee:write");
  const { ids } = await searchParams;
  const list = ids ? ids.split(",").filter(Boolean) : null;
  const [emps, company] = await Promise.all([
    prisma.employee.findMany({
      where: { status: "ACTIVE", ...(list ? { id: { in: list } } : {}) },
      orderBy: { code: "asc" },
      select: { id: true, code: true, fullName: true, nickname: true, position: true, qrKey: true, photoId: true, department: { select: { name: true } } },
    }),
    prisma.companySetting.findUnique({ where: { id: 1 }, select: { name: true } }),
  ]);
  const cards = await Promise.all(emps.map(async (e) => ({ ...e, qr: await QRCode.toString(badgePayload(e.code, e.qrKey), { type: "svg", errorCorrectionLevel: "M", margin: 0 }) })));
  return (
    <main className="min-h-screen bg-white text-black">
      <PrintToolbar backHref={list?.length === 1 ? `/employees/${list[0]}` : "/employees"} />
      <style>{`@page { size: A4; margin: 10mm; } .badge { width: 85.6mm; height: 54mm; break-inside: avoid; }`}</style>
      <div className="mx-auto grid w-fit grid-cols-2 gap-[4mm] p-4 print:p-0">
        {cards.map((c) => (
          <section key={c.id} className="badge flex overflow-hidden rounded-[3mm] border border-slate-300">
            <div className="flex w-[50mm] flex-col justify-between bg-gradient-to-br from-[#1d46be] to-[#2563eb] p-[3mm] text-white">
              <p className="text-[7pt] font-semibold leading-tight opacity-90">{company?.name ?? "บริษัท"}</p>
              <div className="flex items-center gap-[2mm]">
                {c.photoId ? (
                  // eslint-disable-next-line @next/next/no-img-element -- permission-checked attachment
                  <img src={`/api/attachments/${c.photoId}`} alt="" className="h-[16mm] w-[16mm] shrink-0 rounded-full border-2 border-white object-cover" />
                ) : (
                  <span className="flex h-[16mm] w-[16mm] shrink-0 items-center justify-center rounded-full border-2 border-white/70 text-[14pt] font-bold">{nameInitial(c.fullName)}</span>
                )}
                <div className="min-w-0">
                  <p className="text-[9pt] font-bold leading-tight">{c.fullName}</p>
                  {c.nickname && <p className="text-[7.5pt] opacity-90">({c.nickname})</p>}
                  <p className="mt-[1mm] text-[7pt] leading-tight opacity-90">{[c.position, c.department?.name].filter(Boolean).join(" · ")}</p>
                </div>
              </div>
              <p className="font-mono text-[11pt] font-bold tracking-wider">{c.code}</p>
            </div>
            <div className="flex flex-1 flex-col items-center justify-center gap-[1.5mm] p-[2.5mm]">
              <div className="h-[28mm] w-[28mm]" dangerouslySetInnerHTML={{ __html: c.qr }} />
              <p className="text-center text-[6.5pt] leading-tight text-slate-600">สแกนลงเวลา<br />ที่เครื่องหน้าทางเข้า</p>
            </div>
          </section>
        ))}
      </div>
      {cards.length === 0 && <p className="p-8 text-center">ไม่มีพนักงานที่เลือก</p>}
    </main>
  );
}
