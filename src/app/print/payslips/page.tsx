import type { Metadata } from "next";
import { PrintToolbar } from "@/components/ui/print-button";
import { requireActor } from "@/lib/auth/current";
import { prisma } from "@/lib/db";
import { fmtMonth } from "@/lib/format";
import { periodLabel, periodRange, type Part } from "@/lib/payroll";
import { payrollFor } from "@/services/payroll";

export const metadata: Metadata = { title: "สลิปเงินเดือน" };
const f = (n: number) => n.toLocaleString("th-TH", { minimumFractionDigits: 2, maximumFractionDigits: 2 });

/** Payslips, two per A4 page, cut across the middle. ?month&part[&type][&ids=a,b]. An employee prints only their own. */
export default async function Payslips({ searchParams }: { searchParams: Promise<{ month?: string; part?: string; type?: string; ids?: string }> }) {
  const actor = await requireActor();
  const sp = await searchParams;
  const month = /^\d{4}-\d{2}$/.test(sp.month ?? "") ? sp.month! : new Date().toISOString().slice(0, 7);
  const part = ([0, 1, 2].includes(Number(sp.part)) ? Number(sp.part) : 0) as Part;
  const ids = sp.ids?.split(",").filter(Boolean);
  const [rows, company] = await Promise.all([payrollFor(actor, month, part), prisma.companySetting.findUnique({ where: { id: 1 } })]);
  const list = rows.filter((r) => (!ids || ids.includes(r.employee.id)) && (!sp.type || r.employee.payType === sp.type) && (r.pay.gross > 0 || r.pay.days > 0));
  const [a, b] = periodRange(month, part);
  const title = `${fmtMonth(Number(month.slice(0, 4)), Number(month.slice(5)))} · ${periodLabel(month, part)}`;
  return (
    <main className="min-h-screen bg-white text-black">
      <PrintToolbar backHref={`/payroll?month=${month}&part=${part}`} />
      <style>{`@page { size: A4; margin: 10mm; } .slip { break-inside: avoid; } .slip:nth-of-type(2n) { break-after: page; }`}</style>
      <div className="mx-auto max-w-[190mm] space-y-[8mm] p-4 print:p-0">
        {list.map((r) => {
          const p = r.pay;
          const earn: [string, number][] = [
            [r.employee.payType === "DAILY" ? `ค่าแรง (${(p.reg + p.x3).toLocaleString("th-TH", { maximumFractionDigits: 3 })} แรง${p.lp ? ` + ลา ${p.lp} วัน` : ""} × ${f(r.employee.payRate)})` : "เงินเดือน", p.base],
            ["ค่าล่วงเวลา (OT)", p.otAmt],
            ["เบี้ยเลี้ยง / ค่าตำแหน่ง", p.allow],
            ["เบี้ยขยัน", p.dil],
            ["จ่ายคืนค่าใช้จ่าย", p.reimb],
          ];
          const ded: [string, number][] = [["ประกันสังคม", p.sso], ["ภาษีหัก ณ ที่จ่าย", p.tax], ["กองทุนสงเคราะห์ลูกจ้าง", p.fund], ["หักเงินเบิกล่วงหน้า", p.advDed], ["หักอื่น ๆ", p.oth]];
          return (
            <section key={r.employee.id} className="slip rounded border border-slate-400 p-[6mm] text-[10pt]">
              <header className="flex items-start justify-between border-b border-slate-300 pb-2">
                <div>
                  <p className="text-[12pt] font-bold">{company?.name ?? "บริษัท"}</p>
                  <p className="text-[9pt] text-slate-600">สลิปเงินเดือน · {title}{part === 0 ? ` (${Number(a.slice(8))}–${Number(b.slice(8))})` : ""}</p>
                </div>
                <div className="text-right text-[9pt]">
                  <p className="font-semibold">{r.employee.fullName}</p>
                  <p className="text-slate-600">{r.employee.code}{r.employee.position ? ` · ${r.employee.position}` : ""}{r.employee.department ? ` · ${r.employee.department}` : ""}</p>
                  <p className="text-slate-600">มาทำงาน {p.days} วัน · {p.hrs.toLocaleString("th-TH")} ชม.{p.late ? ` · สาย ${p.late}` : ""}</p>
                </div>
              </header>
              <div className="mt-2 grid grid-cols-2 gap-[6mm]">
                {[["รายได้", earn, p.gross], ["รายการหัก", ded, p.sso + p.tax + p.fund + p.advDed + p.oth]].map(([h, items, tot]) => (
                  <table key={h as string} className="w-full">
                    <thead>
                      <tr className="border-b border-slate-300"><th className="py-1 text-left">{h as string}</th><th className="py-1 text-right">บาท</th></tr>
                    </thead>
                    <tbody>
                      {(items as [string, number][]).filter(([, v]) => v).map(([k, v]) => (
                        <tr key={k}><td className="py-0.5">{k}</td><td className="py-0.5 text-right tabular-nums">{f(v)}</td></tr>
                      ))}
                    </tbody>
                    <tfoot>
                      <tr className="border-t border-slate-300 font-semibold"><td className="py-1">รวม</td><td className="py-1 text-right tabular-nums">{f(tot as number)}</td></tr>
                    </tfoot>
                  </table>
                ))}
              </div>
              <div className="mt-2 flex items-end justify-between border-t-2 border-slate-500 pt-2">
                <p className="text-[12pt] font-bold">รับสุทธิ {f(p.net)} บาท</p>
                <p className="text-[9pt] text-slate-600">ลงชื่อผู้รับเงิน ..................................</p>
              </div>
            </section>
          );
        })}
        {list.length === 0 && <p className="p-8 text-center">ไม่มีสลิปในงวดนี้</p>}
      </div>
    </main>
  );
}
