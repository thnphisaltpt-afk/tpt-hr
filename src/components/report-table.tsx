import { cn } from "@/components/ui/cn";
import { fmtDateTime, fmtDay, fmtMoney, fmtNumber } from "@/lib/format";
import type { CellValue, ColKind, ReportColumn } from "@/services/reports";

export function formatCell(kind: ColKind | undefined, v: CellValue): string {
  if (v == null || v === "") return "-";
  if (v instanceof Date) return kind === "date" ? fmtDay(v) : fmtDateTime(v);
  if (typeof v === "number") return kind === "money" ? fmtMoney(v) : fmtNumber(v);
  return v;
}

const isNumeric = (k?: ColKind) => k === "number" || k === "money";

/**
 * One table for report screens and their A4 print versions, so both show identical figures.
 * `variant="print"` is black-on-white with rows that never split across pages (SRS 12.6).
 */
export function ReportTable({
  columns,
  rows,
  totals,
  variant = "screen",
}: {
  columns: ReportColumn[];
  rows: CellValue[][];
  totals?: CellValue[] | null;
  variant?: "screen" | "print";
}) {
  const print = variant === "print";
  if (print) return <ReportPrintTable columns={columns} rows={rows} totals={totals} />;
  return (
    <div className={print ? "overflow-x-auto print:overflow-visible" : "card scroll-thin overflow-x-auto"}>
      <table className={cn("w-full border-collapse", print ? "text-[10.5px] leading-snug" : "text-sm")}>
        <thead className={print ? "[display:table-header-group]" : undefined}>
          <tr className={print ? "border-y border-black" : "border-b border-line bg-surface text-[12px] text-muted"}>
            <th className={cn("text-right", print ? "w-8 px-2 py-2 font-medium" : "w-12 px-3 py-3 font-semibold")}>ลำดับ</th>
            {columns.map((c) => (
              <th key={c.header} className={cn(isNumeric(c.kind) ? "text-right" : "text-left", print ? "px-2 py-2 font-medium" : "whitespace-nowrap px-3 py-3 font-semibold")}>
                {c.header}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map((r, ri) => (
            <tr key={ri} className={print ? "break-inside-avoid border-b border-gray-300" : "dt-row border-b border-line/70 transition-colors last:border-0 hover:bg-brand-soft/60"}>
              <td className={cn("text-right align-top tabular-nums", print ? "px-2 py-1.5" : "px-3 py-2.5 text-muted")}>{ri + 1}</td>
              {columns.map((c, ci) => (
                <td
                  key={c.header}
                  className={cn(
                    "align-top",
                    print ? "px-2 py-1.5" : "px-3 py-2.5",
                    isNumeric(c.kind) && "text-right tabular-nums",
                    c.kind === "code" && cn("whitespace-nowrap font-mono", print ? "text-[10px]" : "text-xs"),
                    !c.kind && "min-w-[6rem]",
                    (c.kind === "date" || c.kind === "datetime") && "whitespace-nowrap",
                  )}
                >
                  {formatCell(c.kind, r[ci])}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
        {totals && rows.length > 0 && (
          <tfoot>
            <tr className={print ? "break-inside-avoid border-y-2 border-black font-bold" : "border-t-2 border-brand/40 bg-brand-soft/60 font-semibold"}>
              <td className={print ? "px-2 py-2" : "px-3 py-3"} />
              {columns.map((c, ci) => (
                <td key={c.header} className={cn(print ? "px-2 py-2" : "px-3 py-3", isNumeric(c.kind) && "text-right tabular-nums")}>
                  {ci === 0 ? "รวม" : totals[ci] == null ? "" : formatCell(c.kind, totals[ci])}
                </td>
              ))}
            </tr>
          </tfoot>
        )}
      </table>
    </div>
  );
}

/**
 * A4 portrait print of a report (v1.52). Columns marked `under` print beneath their parent column in a smaller grey
 * line, so a 12–15 column report fits the page width at a readable size. Codes stay on one line, numbers line up.
 */
function ReportPrintTable({ columns, rows, totals }: { columns: ReportColumn[]; rows: CellValue[][]; totals?: CellValue[] | null }) {
  const idx = new Map(columns.map((c, i) => [c.header, i]));
  const shown = columns.map((c, i) => ({ c, i })).filter(({ c }) => !c.under || !idx.has(c.under));
  const kids = new Map(shown.map(({ c }) => [c.header, columns.map((k, i) => ({ k, i })).filter(({ k }) => k.under === c.header)]));
  const dense = shown.length > 9;
  const pad = dense ? "px-1 py-1" : "px-1.5 py-1";
  const cellCls = (c: ReportColumn) =>
    cn(
      "border border-gray-400 align-top",
      pad,
      isNumeric(c.kind) && "text-right tabular-nums whitespace-nowrap",
      c.kind === "code" && "whitespace-nowrap font-mono text-[0.92em]",
      (c.kind === "date" || (c.kind === "datetime" && !dense)) && "whitespace-nowrap",
    );
  // In a dense table a date-time prints as the date with the time on a line of its own.
  const value = (c: ReportColumn, v: CellValue) => {
    const text = formatCell(c.kind, v);
    if (!dense || c.kind !== "datetime" || !(v instanceof Date)) return text;
    const cut = text.lastIndexOf(" ");
    return cut < 0 ? (
      text
    ) : (
      <>
        <span className="whitespace-nowrap">{text.slice(0, cut)}</span> <span className="whitespace-nowrap">{text.slice(cut + 1)}</span>
      </>
    );
  };
  return (
    <table className={cn("print-table w-full border-collapse leading-snug", dense ? "text-[10px]" : "text-[11px]")}>
      <thead>
        <tr>
          <th className={cn("w-7 border border-gray-500 bg-gray-100 text-right align-bottom font-semibold", pad)}>ที่</th>
          {shown.map(({ c }) => (
            <th key={c.header} className={cn("border border-gray-500 bg-gray-100 align-bottom font-semibold", pad, isNumeric(c.kind) ? "text-right" : "text-left")}>
              {c.header}
              {kids.get(c.header)!.map(({ k }) => (
                <span key={k.header} className="block text-[0.9em] font-normal text-gray-600">
                  {k.header}
                </span>
              ))}
            </th>
          ))}
        </tr>
      </thead>
      <tbody>
        {rows.map((r, ri) => (
          <tr key={ri} className="break-inside-avoid">
            <td className={cn("border border-gray-400 text-right align-top tabular-nums text-gray-700", pad)}>{ri + 1}</td>
            {shown.map(({ c, i }) => (
              <td key={c.header} className={cellCls(c)}>
                {value(c, r[i])}
                {kids.get(c.header)!.map(({ k, i: ki }) =>
                  r[ki] == null || r[ki] === "" ? null : (
                    <span
                      key={k.header}
                      className={cn("block whitespace-normal text-[0.9em] text-gray-600", k.kind === "code" ? "font-mono" : "font-sans", isNumeric(c.kind) && "text-right")}
                    >
                      {value(k, r[ki])}
                    </span>
                  ),
                )}
              </td>
            ))}
          </tr>
        ))}
      </tbody>
      {totals && rows.length > 0 && (
        <tfoot>
          <tr className="break-inside-avoid font-bold">
            <td className={cn("border border-gray-500 bg-gray-100", pad)} />
            {shown.map(({ c, i }, si) => (
              <td key={c.header} className={cn("border border-gray-500 bg-gray-100", pad, isNumeric(c.kind) && "text-right tabular-nums whitespace-nowrap")}>
                {si === 0 ? "รวม" : totals[i] == null ? "" : formatCell(c.kind, totals[i])}
              </td>
            ))}
          </tr>
        </tfoot>
      )}
    </table>
  );
}
