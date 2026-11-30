import type { Metadata } from "next";
import { PrintToolbar } from "@/components/ui/print-button";
import { requireActor } from "@/lib/auth/current";
import { prisma } from "@/lib/db";
import { JOB_KINDS, plainName, cellValue, isJobHoliday, jobDays, jobHolidayName, jobTotals, multiplierOf, type JobKind } from "@/lib/job-wage";
import { jobCalendar, listJobSheets } from "@/services/job-wage";

export const metadata: Metadata = { title: "พิมพ์ตารางค่าแรงงานซ่อม" };

const m2 = (v: number) => v.toLocaleString("th-TH", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const pm = (v: number) => (v ? v.toLocaleString("th-TH", { minimumFractionDigits: v % 1 ? 2 : 0, maximumFractionDigits: 2 }) : "-");
const p1 = (v: number) => (v ? v.toFixed(1) : "");
const dl = (d: string) => new Date(`${d}T00:00:00`).toLocaleDateString("th-TH", { day: "numeric", month: "short", year: "2-digit" });
const TL: Record<JobKind, string> = { n: "รวมทำงานปกติ", o: "รวม OT ปกติ", h: "รวมทำงานวันหยุด", ho: "รวม OT วันหยุด" };
const ML: Record<JobKind, string> = { n: "รวมค่าแรงปกติ", o: "รวมค่าแรงโอที", h: "รวมค่าแรงวันหยุด", ho: "รวมค่าแรง OT วันหยุด" };

/** One job per A4 landscape page, laid out as the company's Excel sheet. ?id= one job, none = every job (oldest first). */
export default async function PrintJobWages({ searchParams }: { searchParams: Promise<{ id?: string }> }) {
  const actor = await requireActor("payroll:read");
  const { id } = await searchParams;
  const all = (await listJobSheets(actor)).filter((s) => !id || s.id === id).reverse();
  const [cals, emps] = await Promise.all([Promise.all(all.map((s) => jobCalendar(s.fromDate, s.toDate))), prisma.employee.findMany({ select: { fullName: true, nickname: true } })]);
  const nicks = new Map(emps.map((e) => [plainName(e.fullName), e.nickname ?? ""]));
  return (
    <main className="min-h-screen bg-white text-black">
      <PrintToolbar backHref={id ? `/job-wages/${id}` : "/job-wages"} />
      <style>{`@page { size: A4 landscape; margin: 8mm; }
        .jb { break-after: page; } .jb:last-child { break-after: auto; }
        .jx { width: 100%; border-collapse: collapse; border: 1.5px solid #222; font-size: 11.5px; line-height: 1.15; -webkit-print-color-adjust: exact; print-color-adjust: exact; }
        .jx td, .jx th { border: 1px solid #333; padding: 1px 4px; height: 24px; }
        .jx th { font-weight: 600; text-align: center; }
        .jx .t { background: #b4c6e7; font-size: 18px; font-weight: 700; height: 40px; }
        .jx .rt { background: #8eaadb; } .jx .m { background: #d9e1f2; }
        .jx .b td { background: #b4c6e7; font-weight: 700; } .jx .s td { background: #d9e1f2; font-weight: 700; }
        .jx .n td { background: #b4c6e7; font-weight: 700; font-size: 15px; height: 34px; }
        .jx .red { color: #e00000; } .jx .c { text-align: center; } .jx .r { text-align: right; } .jx .l { text-align: left; white-space: nowrap; }`}</style>
      <div className="p-4 print:p-0">
        {all.length === 0 && <p className="text-center text-slate-500">ยังไม่มีตารางงาน</p>}
        {all.map((j, idx) => {
          const cal = cals[idx];
          const D = jobDays(j);
          const t = jobTotals(j, cal);
          const K: JobKind[] = D.some((d) => isJobHoliday(j, cal, d)) || t.units.h || t.units.ho ? [...JOB_KINDS] : ["n", "o"];
          const NC = 5 + D.length * 2 + K.length * 2 + 4;
          const hr = (d: string) => (isJobHoliday(j, cal, d) ? "red" : "");
          const rk = (k: JobKind) => (k.startsWith("h") ? "red" : "");
          const rng = D.length ? `${dl(D[0])}${D.length > 1 ? ` - ${dl(D[D.length - 1])}` : ""}` : "";
          const mul = JOB_KINDS.some((k) => multiplierOf(j, k) !== 1);
          return (
            <div key={j.id} className="jb">
              <table className="jx">
                <thead>
                  <tr><th className="t" colSpan={NC}>{j.name}{rng ? `  วันที่ ${rng}` : ""}</th></tr>
                  <tr>
                    <th rowSpan={2} style={{ width: 30 }}>ลำดับ</th><th rowSpan={2}>รายชื่อ</th><th rowSpan={2}>ชื่อเล่น</th><th rowSpan={2} style={{ width: 80 }}>ตำแหน่ง</th><th rowSpan={2} className="rt" style={{ width: 50 }}>ค่าแรง</th>
                    {D.map((d) => <th key={d} colSpan={2} className={hr(d)} style={{ whiteSpace: "nowrap", fontSize: 10.5 }}>{dl(d)}{isJobHoliday(j, cal, d) && <div style={{ fontSize: 9.5, fontWeight: 400 }}>{jobHolidayName(j, cal, d)}</div>}</th>)}
                    {K.map((k) => <th key={`u${k}`} rowSpan={2} className={rk(k)} style={{ width: 50 }}>{TL[k]}</th>)}
                    {K.map((k) => <th key={`a${k}`} rowSpan={2} className={rk(k)} style={{ width: 62 }}>{ML[k]}</th>)}
                    <th rowSpan={2} style={{ width: 44 }}>วันทำงานปกติ</th><th rowSpan={2} style={{ width: 44 }}>วันทำงานจริง</th><th rowSpan={2} style={{ width: 44 }}>จำนวนแรง</th>
                    <th rowSpan={2} className="m" style={{ width: 72 }}>รวมค่าจ้าง</th>
                  </tr>
                  <tr>{D.flatMap((d) => [<th key={`${d}w`} className={hr(d)} style={{ width: 32 }}>ปกติ</th>, <th key={`${d}t`} className="red" style={{ width: 32 }}>โอที</th>])}</tr>
                </thead>
                <tbody>
                  {j.rows.map((r, i) => (
                    <tr key={String(r.id)}>
                      <td className="c">{i + 1}</td><td className="l">{r.name}</td><td className="l">{nicks.get(plainName(r.name)) || ""}</td><td className="l">{r.pos}</td><td className="c">{Number(r.rate) ? pm(Number(r.rate)) : ""}</td>
                      {D.flatMap((d) => [<td key={`${d}w`} className={`c ${hr(d)}`}>{p1(cellValue(r, d, "w"))}</td>, <td key={`${d}t`} className="c red">{p1(cellValue(r, d, "t"))}</td>])}
                      {K.map((k) => <td key={`u${k}`} className={`r ${rk(k)}`}>{t.rows[i].units[k] || "-"}</td>)}
                      {K.map((k) => <td key={`a${k}`} className={`r ${rk(k)}`}>{pm(t.rows[i].amounts[k])}</td>)}
                      <td className="c">{t.workdays}</td><td className="c">{t.rows[i].daysWorked}</td><td className="r">{t.rows[i].allUnits || "-"}</td>
                      <td className="r m">{pm(t.rows[i].total)}</td>
                    </tr>
                  ))}
                  <tr>{Array.from({ length: NC - 1 }, (_, i) => <td key={i} />)}<td className="m" /></tr>
                  <tr className="b">
                    <td colSpan={5 + D.length * 2} />
                    {K.map((k) => <td key={`u${k}`} className={`r ${rk(k)}`}>{t.units[k] || "-"}</td>)}
                    {K.map((k) => <td key={`a${k}`} className={`r ${rk(k)}`}>{pm(t.amounts[k])}</td>)}
                    <td /><td className="c">{t.daysWorked}</td><td className="r">{t.allUnits || "-"}</td>
                    <td className="r">{pm(t.labour)}</td>
                  </tr>
                  {j.expenses.map((x, i) => (
                    <tr key={String(x.id)}><td className="c">{i + 1}</td><td className="l" colSpan={NC - 2}>{x.n}</td><td className="r">{m2(Number(x.a) || 0)}</td></tr>
                  ))}
                  <tr className="s"><td colSpan={NC - 1} className="r">รวมค่าใช้จ่ายของใช้ในงาน</td><td className="r">{m2(t.expenses)}</td></tr>
                  <tr className="s"><td colSpan={NC - 1} className="r">ค่าแรง</td><td className="r">{m2(t.labour)}</td></tr>
                  <tr className="n"><td colSpan={NC - 1} className="c">รวมสุทธิ</td><td className="r">{m2(t.net)}</td></tr>
                </tbody>
              </table>
              {mul && <p className="mt-1 text-[11px]">ตัวคูณค่าแรง: {JOB_KINDS.map((k) => `${TL[k].replace("รวม", "")} ×${multiplierOf(j, k)}`).join(" • ")}</p>}
            </div>
          );
        })}
      </div>
    </main>
  );
}
