import { levelText, suspension } from "@/lib/warning";

type W = {
  docNo: string; date: Date; type: string; level: number; levelText: string; incidentDate: Date | null; details: string; issuedByName: string;
  suspendDays: number | null; suspendFrom: Date | null; status: string; acknowledgedAt: Date | null; witness: string | null;
  employee: { code: string; fullName: string; position: string | null; photoId: string | null; department: { name: string } | null };
};
const th = (d: Date | null | undefined | string) => (d ? new Date(typeof d === "string" ? `${d}T00:00:00Z` : d).toLocaleDateString("th-TH", { day: "numeric", month: "long", year: "numeric", timeZone: "UTC" }) : "");

/** The warning letter on A4, worded as the old app's letter (hr-warn). Used on screen and for printing. */
export function WarningLetter({ w, company }: { w: W; company: string }) {
  const lv = w.levelText || levelText(w.level, w.suspendDays);
  const sus = w.suspendDays && w.suspendFrom ? suspension(w.suspendFrom.toISOString().slice(0, 10), w.suspendDays) : null;
  const sig = (label: string, name?: string) => (
    <div className="text-center text-[10.5pt] leading-7">
      <div>ลงชื่อ ................................</div>
      <div>({name || "................................"})</div>
      <div>{label}</div>
      <div>วันที่ ......./......./.......</div>
    </div>
  );
  return (
    <article className="mx-auto w-full max-w-[190mm] bg-white p-[14mm] text-[11.5pt] leading-[1.75] text-black shadow-card print:p-0 print:shadow-none">
      <header className="border-b-2 border-black pb-2 text-center text-[15pt] font-bold">{company}</header>
      <div className="mt-3 flex items-start justify-between gap-4">
        <h1 className="mt-6 flex-1 text-center text-[16pt] font-bold">หนังสือตักเตือน</h1>
        {w.employee.photoId ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img src={`/api/attachments/${w.employee.photoId}`} alt="" className="h-[100px] w-[80px] border border-black object-cover" />
        ) : (
          <div className="flex h-[100px] w-[80px] items-center justify-center border border-black text-[9pt]">ติดรูปถ่าย</div>
        )}
      </div>
      <div className="mt-2 flex justify-between"><span>เลขที่ {w.docNo}</span><span>วันที่ {th(w.date)}</span></div>
      <p className="mt-3"><b>เรียน</b> คุณ{w.employee.fullName} ตำแหน่ง {w.employee.position ?? "-"} แผนก {w.employee.department?.name ?? "-"} (รหัส {w.employee.code})</p>
      <p><b>เรื่อง</b> {lv} กรณี{w.type}</p>
      <p className="mt-2 whitespace-pre-wrap"><b>ข้อเท็จจริง:</b> เมื่อ{w.incidentDate ? `วันที่ ${th(w.incidentDate)}` : "ที่ผ่านมา"} {w.details}</p>
      <p className="mt-2 indent-10">บริษัทจึงมีหนังสือฉบับนี้ตักเตือนในระดับ “{lv}” และขอให้ท่านปฏิบัติตามระเบียบข้อบังคับเกี่ยวกับการทำงานอย่างเคร่งครัด หากกระทำผิดในลักษณะเดียวกันซ้ำอีก บริษัทจะพิจารณาดำเนินการตามระเบียบต่อไป</p>
      {sus && (
        <p className="mt-2"><b>คำสั่งพักงาน:</b> ให้ท่านพักงานเป็นเวลา {w.suspendDays} วัน ตั้งแต่วันที่ {th(sus.from)} ถึงวันที่ {th(sus.to)} และกลับเข้าทำงานตามปกติในวันที่ {th(sus.back)} ทั้งนี้การจ่ายค่าจ้างระหว่างพักงานเป็นไปตามข้อบังคับเกี่ยวกับการทำงานของบริษัท</p>
      )}
      <p className="mt-3 rounded border border-slate-400 p-2 text-[9.5pt]"><b>อ้างอิง:</b> พ.ร.บ.คุ้มครองแรงงาน พ.ศ. 2541 ม.119(4) — หนังสือเตือนมีผล 1 ปีนับแต่วันที่กระทำผิด</p>
      <div className="mt-10 grid grid-cols-3 gap-2">
        {sig("พนักงานรับทราบ", w.employee.fullName)}
        {sig("ผู้ตรวจสอบ", w.issuedByName)}
        {sig("ผู้จัดการ")}
      </div>
      {w.status === "REFUSED" && (
        <p className="mt-6 text-[10pt]">พนักงานปฏิเสธการลงชื่อรับทราบ เมื่อวันที่ {th(w.acknowledgedAt)} ต่อหน้าพยาน: ลงชื่อ ................................ ({w.witness})</p>
      )}
    </article>
  );
}
