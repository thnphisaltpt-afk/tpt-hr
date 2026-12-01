import type { Cell, Report } from "@/services/reports";

const fmt = (v: Cell, money?: boolean) =>
  typeof v === "number" ? v.toLocaleString("th-TH", money ? { minimumFractionDigits: 2, maximumFractionDigits: 2 } : { maximumFractionDigits: 2 }) : (v ?? "");

/** A report's table, used on screen and on paper. */
export function ReportTable({ r, print = false }: { r: Report; print?: boolean }) {
  const td = print ? "border border-slate-500 px-1.5 py-0.5" : "border-b border-line px-3 py-2";
  return (
    <table className={`w-full border-collapse ${print ? "text-[9.5pt]" : "text-sm"}`}>
      <thead className={print ? "" : "bg-surface text-[12px] text-muted"}>
        <tr>{r.columns.map((c, i) => <th key={i} className={`${td} font-semibold ${c.align === "right" ? "text-right" : "text-left"}`}>{c.header}</th>)}</tr>
      </thead>
      <tbody>
        {r.rows.length === 0 && <tr><td colSpan={r.columns.length} className={`${td} py-8 text-center text-muted`}>ไม่มีข้อมูลในช่วงนี้</td></tr>}
        {r.rows.map((row, i) => (
          <tr key={i} className={print ? "" : "hover:bg-surface/60"}>
            {row.map((v, j) => <td key={j} className={`${td} ${r.columns[j]?.align === "right" ? "text-right tabular-nums" : ""}`}>{fmt(v, r.columns[j]?.money)}</td>)}
          </tr>
        ))}
      </tbody>
      {r.totals && r.rows.length > 0 && (
        <tfoot className="font-semibold">
          <tr className={print ? "bg-slate-100" : "bg-surface"}>{r.totals.map((v, j) => <td key={j} className={`${td} ${r.columns[j]?.align === "right" ? "text-right tabular-nums" : ""}`}>{fmt(v, r.columns[j]?.money)}</td>)}</tr>
        </tfoot>
      )}
    </table>
  );
}
