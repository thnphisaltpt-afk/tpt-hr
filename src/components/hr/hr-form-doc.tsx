import type { Block, RenderedForm, Seg } from "@/lib/hr-forms";

/** One HR form on A4, laid out as the old app printed it (letterhead, title, number/date, paragraphs, fill-in lines, signatures). */
export function HrFormDoc({ r, company, docNo, date }: { r: RenderedForm; company: string; docNo: string; date: string }) {
  const S = ({ segs }: { segs: Seg[] }) => (
    <>
      {segs.map((s, i) => (typeof s === "string" ? <span key={i}>{s}</span> : <span key={i} className={`inline-block border-b border-dotted border-black align-baseline ${s.blank === "short" ? "min-w-[4em]" : "min-w-[13em]"}`}>&nbsp;</span>))}
    </>
  );
  const block = (b: Block, i: number) => {
    switch (b.kind) {
      case "salutation": return <p key={i} className="mb-2"><S segs={b.segs} /></p>;
      case "numbered": return <div key={i} className="my-[3px] ml-[2.5em] flex"><span className="w-[1.8em] shrink-0">{b.num}</span><span className="flex-1"><S segs={b.segs} /></span></div>;
      case "clause": return <div key={i} className="my-1 ml-[2.5em] flex"><b className="w-[3.2em] shrink-0">{b.num}</b><span className="flex-1"><S segs={b.segs} /></span></div>;
      case "check": return <p key={i} className="mb-1 ml-[2.5em] mt-2.5 [word-spacing:.4em]"><S segs={b.segs} /></p>;
      case "table":
        return (
          <table key={i} className="my-2 w-full border-collapse text-[10pt]">
            <thead><tr>{b.head.map((h, k) => <th key={k} className={`border border-slate-500 px-1.5 py-0.5 ${b.right.includes(k) ? "text-right" : "text-left"}`}>{h}</th>)}</tr></thead>
            <tbody>
              {b.rows.length === 0 && <tr><td colSpan={b.head.length} className="border border-slate-500 px-1.5 py-1 text-center text-slate-500">ไม่มีรายการ</td></tr>}
              {b.rows.map((row, k) => <tr key={k}>{row.map((c, j) => <td key={j} className={`border border-slate-500 px-1.5 py-0.5 ${b.right.includes(j) ? "text-right tabular-nums" : ""}`}>{c}</td>)}</tr>)}
            </tbody>
          </table>
        );
      default: return <p key={i} className="my-1 indent-[2.5em]"><S segs={b.segs} /></p>;
    }
  };
  const sig = (label: string, name?: string) => (
    <div className="flex-1 text-center leading-7">
      <div>ลงชื่อ ................................ {label}</div>
      <div>({name || "................................"})</div>
    </div>
  );
  if (r.edited)
    return (
      <article className="mx-auto w-full max-w-[190mm] bg-white p-[14mm] text-[11.5pt] leading-[1.75] text-black shadow-card print:p-0 print:shadow-none">
        <p className="no-print mb-3 rounded border border-amber-400 bg-amber-50 p-2 text-[10pt]">ฉบับนี้ถูกแก้ไขข้อความด้วยมือในระบบเดิม แสดงตามข้อความที่แก้ไว้</p>
        {r.blocks.map((b, i) => <p key={i} className="my-1">{"segs" in b ? b.segs.map((s) => (typeof s === "string" ? s : "")).join("") : ""}</p>)}
      </article>
    );
  return (
    <article className="mx-auto w-full max-w-[190mm] bg-white p-[14mm] text-[11.5pt] leading-[1.75] text-black shadow-card print:p-0 print:shadow-none">
      <header className="border-b-2 border-black pb-2 text-center text-[15pt] font-bold">{company}</header>
      <h1 className="mt-4 text-center text-[15pt] font-bold">{r.title}</h1>
      <div className="mt-2 flex justify-between"><span>เลขที่ {docNo}</span><span>วันที่ {date}</span></div>
      <div className="mt-1.5">{r.blocks.map(block)}</div>
      {r.lines.length > 0 && (
        <div className="mt-2.5 grid grid-cols-[fit-content(46%)_1fr] items-end gap-x-2.5">
          {r.lines.map((l, i) =>
            l.kind === "check" ? (
              <div key={i} className="col-span-2 pt-2 [word-spacing:.4em]">{l.text}</div>
            ) : (
              [<span key={`l${i}`} className="pt-2">{l.label}</span>, <b key={`v${i}`} className="min-h-[calc(1.5em+8px)] border-b border-dotted border-slate-700 px-1 pt-2 font-normal"><S segs={l.value} /></b>]
            ),
          )}
        </div>
      )}
      {r.signature.kind === "contract" ? (
        <div className="mt-12 space-y-10">
          <div className="flex gap-6">{sig("ผู้ว่าจ้าง", r.signature.boss)}{sig("ลูกจ้าง", r.signature.employee)}</div>
          <div className="flex gap-6">{sig("พยาน")}{sig("พยาน")}</div>
        </div>
      ) : r.signature.kind === "none" ? null : (
        <div className="mt-12 flex gap-3 text-[10.5pt]">
          {[["พนักงาน", r.signature.kind === "three" ? r.signature.employee : ""], ["ผู้ตรวจสอบ", ""], ["ผู้จัดการ", ""]].map(([l, n]) => (
            <div key={l} className="flex-1 text-center leading-7">
              <div>ลงชื่อ ................................</div>
              <div>({n || "................................"})</div>
              <div>{l}</div>
              <div>วันที่ ......./......./.......</div>
            </div>
          ))}
        </div>
      )}
    </article>
  );
}
