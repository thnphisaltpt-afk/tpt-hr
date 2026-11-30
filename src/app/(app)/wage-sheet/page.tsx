import type { Metadata } from "next";
import { FilterBar, FilterSelect } from "@/components/ui/filter-bar";
import { PageHeader } from "@/components/ui/page-header";
import { PrintToolbar } from "@/components/ui/print-button";
import { requireActor } from "@/lib/auth/current";
import { bangkokNow } from "@/lib/clock";
import { prisma } from "@/lib/db";
import { fmtDay, fmtMonth } from "@/lib/format";
import { periodLabel, periodRange, type Part } from "@/lib/payroll";
import { monthOptions } from "@/lib/request-status";
import { param, type SearchParams } from "@/lib/search-params";
import { payroll } from "@/services/payroll";

export const metadata: Metadata = { title: "ใบจ่ายค่าแรง" };
const f = (n: number) => (n ? n.toLocaleString("th-TH", { minimumFractionDigits: 2, maximumFractionDigits: 2 }) : "-");

/**
 * Wage sheet for a period (old v67.7): one line per person with a signature box, printed A4 landscape. Uses the same
 * figures as payslips (typed-over figures included), so what people sign for is what they are paid.
 */
export default async function WageSheetPage({ searchParams }: { searchParams: Promise<SearchParams> }) {
  await requireActor("payroll:read");
  const sp = await searchParams;
  const today = bangkokNow().date;
  const month = /^\d{4}-\d{2}$/.test(param(sp, "month") ?? "") ? param(sp, "month")! : today.slice(0, 7);
  const part = (["1", "2"].includes(param(sp, "part") ?? "") ? Number(param(sp, "part")) : Number(today.slice(8)) <= 15 ? 1 : 2) as Part;
  const type = param(sp, "type") ?? "DAILY";
  const [rows, company, sheet] = await Promise.all([payroll(month, part), prisma.companySetting.findUnique({ where: { id: 1 } }), prisma.wageSheet.findUnique({ where: { period: `${month}|${part}` } })]);
  const list = rows.filter((r) => (type === "ALL" || r.employee.payType === type) && (r.pay.gross > 0 || r.pay.days > 0));
  const [a, b] = periodRange(month, part);
  const t = (k: "base" | "otAmt" | "allow" | "gross" | "sso" | "advDed" | "oth" | "net") => list.reduce((n, r) => n + (r.pay[k] as number), 0);
  return (
    <>
      <div className="no-print">
        <PageHeader title="ใบจ่ายค่าแรง" description={`${fmtMonth(Number(month.slice(0, 4)), Number(month.slice(5)))} · ${periodLabel(month, part)} · พิมพ์ A4 แนวนอนพร้อมช่องลายเซ็น`} />
        <FilterBar basePath="/wage-sheet">
          <FilterSelect label="เดือน" name="month" defaultValue={month} options={monthOptions(today)} />
          <FilterSelect label="งวด" name="part" defaultValue={String(part)} options={[{ value: "1", label: "งวด 1 (1–15)" }, { value: "2", label: "งวด 2 (16–สิ้นเดือน)" }]} />
          <FilterSelect label="พนักงาน" name="type" defaultValue={type} options={[{ value: "DAILY", label: "รายวัน" }, { value: "MONTHLY", label: "รายเดือน" }, { value: "ALL", label: "ทุกคน" }]} />
        </FilterBar>
        <PrintToolbar backHref={`/payroll?month=${month}&part=${part}`} />
      </div>
      <style>{`@media print { @page { size: A4 landscape; margin: 8mm; } }`}</style>
      <section className="card overflow-x-auto bg-white p-4 text-black print:border-0 print:p-0 print:shadow-none">
        <header className="mb-2 flex items-end justify-between">
          <div>
            <p className="text-[13pt] font-bold">{company?.name ?? "บริษัท"}</p>
            <p className="text-[10pt]">ใบจ่ายค่าแรง{type === "DAILY" ? "พนักงานรายวัน" : type === "MONTHLY" ? "พนักงานรายเดือน" : ""} · ตั้งแต่ {fmtDay(new Date(`${a}T00:00:00Z`))} ถึง {fmtDay(new Date(`${b}T00:00:00Z`))}</p>
          </div>
          <p className="text-[10pt]">วันที่จ่าย {sheet?.payDate ? fmtDay(sheet.payDate) : "................"}</p>
        </header>
        <table className="w-full border-collapse text-[9.5pt]">
          <thead>
            <tr className="[&>th]:border [&>th]:border-slate-400 [&>th]:px-1.5 [&>th]:py-1 [&>th]:font-semibold">
              <th>ลำดับ</th><th className="text-left">ชื่อ-นามสกุล</th><th>ค่าแรง/วัน</th><th>วันมา</th><th>แรง</th><th>ค่าแรง</th><th>OT</th><th>เบี้ยเลี้ยง</th><th>รวม</th><th>ประกันสังคม</th><th>เงินเบิก</th><th>หักอื่น</th><th>สุทธิ</th><th className="w-[30mm]">ลายเซ็น</th>
            </tr>
          </thead>
          <tbody>
            {list.map((r, i) => (
              <tr key={r.employee.id} className="[&>td]:border [&>td]:border-slate-400 [&>td]:px-1.5 [&>td]:py-1.5 [&>td]:text-right [&>td]:tabular-nums">
                <td className="!text-center">{i + 1}</td>
                <td className="!text-left whitespace-nowrap">{r.employee.fullName}</td>
                <td>{r.employee.payType === "DAILY" ? f(r.employee.payRate) : "-"}</td>
                <td>{r.pay.days}</td>
                <td>{(r.pay.reg + r.pay.x3).toLocaleString("th-TH", { maximumFractionDigits: 3 })}{r.pay.lp ? ` +${r.pay.lp}` : ""}</td>
                <td>{f(r.pay.base)}</td>
                <td>{f(r.pay.otAmt)}</td>
                <td>{f(r.pay.allow + r.pay.dil)}</td>
                <td>{f(r.pay.gross)}</td>
                <td>{f(r.pay.sso)}</td>
                <td>{f(r.pay.advDed)}</td>
                <td>{f(r.pay.oth + r.pay.tax + r.pay.fund)}</td>
                <td className="font-bold">{f(r.pay.net)}</td>
                <td />
              </tr>
            ))}
          </tbody>
          <tfoot>
            <tr className="font-semibold [&>td]:border [&>td]:border-slate-400 [&>td]:px-1.5 [&>td]:py-1.5 [&>td]:text-right [&>td]:tabular-nums">
              <td colSpan={5} className="!text-center">รวม {list.length} คน</td>
              <td>{f(t("base"))}</td><td>{f(t("otAmt"))}</td><td>{f(t("allow"))}</td><td>{f(t("gross"))}</td><td>{f(t("sso"))}</td><td>{f(t("advDed"))}</td><td>{f(t("oth"))}</td><td>{f(t("net"))}</td><td />
            </tr>
          </tfoot>
        </table>
        <div className="mt-8 grid grid-cols-3 gap-8 text-center text-[10pt]">
          {["ผู้จัดทำ", "ผู้ตรวจสอบ", "ผู้อนุมัติจ่าย"].map((s) => <p key={s}>ลงชื่อ ....................................<br />({s})</p>)}
        </div>
      </section>
    </>
  );
}
