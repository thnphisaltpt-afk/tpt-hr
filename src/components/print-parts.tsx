import type { ReactNode } from "react";
import { fmtDateTime } from "@/lib/format";

/**
 * Building blocks for the A4 printouts inside <PrintDocument> (layout v1.52): black-on-white, light rules, a grey
 * header row and soft zebra rows, numbers in tabular figures. Sizes: section title 13.5px, info 12.5px, table 11.5px.
 */

export function PrintSection({ title, children, note }: { title: string; children: ReactNode; note?: ReactNode }) {
  return (
    <section className="mt-5 break-inside-avoid-page">
      <h2 className="mb-2 flex items-baseline gap-2 border-b border-gray-400 pb-1 text-[13.5px] font-bold leading-tight">
        <span className="inline-block h-[0.95em] w-[3px] translate-y-[0.1em] bg-black" aria-hidden="true" />
        {title}
      </h2>
      {children}
      {note && <p className="mt-1.5 text-[10.5px] leading-snug text-gray-700">{note}</p>}
    </section>
  );
}

/** Label/value pairs, two pairs per row (one per row with `single`). */
export function PrintInfo({ rows, single }: { rows: [string, ReactNode][]; single?: boolean }) {
  const per = single ? 1 : 2;
  const pairs: [string, ReactNode][][] = [];
  for (let i = 0; i < rows.length; i += per) pairs.push(rows.slice(i, i + per));
  return (
    <table className="w-full border-collapse text-[12.5px]">
      <tbody>
        {pairs.map((pair, i) => (
          <tr key={i} className="break-inside-avoid border-b border-dotted border-gray-300 align-top">
            {pair.map(([k, v]) => (
              <td key={k} className={single ? "py-1.5" : "w-1/2 py-1.5 pr-4"} colSpan={pair.length < per ? per : 1}>
                <div className="flex gap-2">
                  <span className="w-[34mm] shrink-0 text-gray-700">{k}</span>
                  <span className="min-w-0 flex-1 whitespace-pre-line font-medium">{v ?? "-"}</span>
                </div>
              </td>
            ))}
          </tr>
        ))}
      </tbody>
    </table>
  );
}

export interface PrintColumn {
  label: string;
  align?: "right" | "center";
  className?: string;
}

/** Table header and cell classes shared by the hand-built print tables, so every printout looks the same. */
export const PT = {
  table: "print-table w-full border-collapse text-[11.5px] leading-snug",
  th: "border border-gray-500 bg-gray-100 px-1.5 py-1.5 align-bottom text-[11px] font-semibold",
  td: "border border-gray-400 px-1.5 py-1 align-top",
  num: "border border-gray-400 px-1.5 py-1 align-top text-right tabular-nums whitespace-nowrap",
  foot: "border border-gray-500 bg-gray-100 px-1.5 py-1.5 font-bold",
  sub: "block text-[10px] leading-tight text-gray-600",
};

export function PrintTable({ columns, rows, footer, empty = "ไม่มีรายการ" }: { columns: PrintColumn[]; rows: ReactNode[][]; footer?: ReactNode[]; empty?: string }) {
  const align = (c: PrintColumn) => (c.align === "right" ? "text-right tabular-nums" : c.align === "center" ? "text-center" : "text-left");
  if (rows.length === 0) return <p className="border border-dashed border-gray-400 p-2.5 text-center text-[11.5px] text-gray-600">{empty}</p>;
  return (
    <table className={PT.table}>
      <thead>
        <tr>
          {columns.map((c) => (
            <th key={c.label} className={`${PT.th} ${align(c)} ${c.className ?? ""}`}>
              {c.label}
            </th>
          ))}
        </tr>
      </thead>
      <tbody>
        {rows.map((r, i) => (
          <tr key={i} className="break-inside-avoid">
            {r.map((cell, j) => (
              <td key={j} className={`${PT.td} ${align(columns[j])}`}>
                {cell}
              </td>
            ))}
          </tr>
        ))}
      </tbody>
      {footer && (
        <tfoot>
          <tr className="break-inside-avoid">
            {footer.map((cell, j) => (
              <td key={j} className={`${PT.foot} ${align(columns[j])}`}>
                {cell}
              </td>
            ))}
          </tr>
        </tfoot>
      )}
    </table>
  );
}

/** Status trail: when, who, which status, note. */
export function PrintHistory({
  items,
  map,
  name,
}: {
  items: {
    id: string;
    toStatus: string;
    createdAt: Date;
    actorId: string | null;
    note: string | null;
  }[];
  map: Record<string, { label: string }>;
  name: (id: string | null) => string;
}) {
  return (
    <PrintTable
      columns={[{ label: "วันเวลา", className: "w-[30mm]" }, { label: "สถานะ", className: "w-[34mm]" }, { label: "ผู้ดำเนินการ", className: "w-[36mm]" }, { label: "หมายเหตุ" }]}
      rows={items.map((h) => [fmtDateTime(h.createdAt), map[h.toStatus]?.label ?? h.toStatus, name(h.actorId), h.note ?? ""])}
    />
  );
}

/**
 * Attached photos printed as evidence, in frames of one height so rows line up: one photo prints large, two or more
 * print two to a row. PDFs are listed by name (open them separately to print).
 */
export function PrintAttachments({ files, title = "หลักฐานแนบ" }: { files: { id: string; fileName: string; mimeType: string }[]; title?: string }) {
  if (files.length === 0) return null;
  const images = files.filter((f) => f.mimeType.startsWith("image/"));
  const others = files.filter((f) => !f.mimeType.startsWith("image/"));
  const one = images.length === 1;
  return (
    <PrintSection title={`${title} (${files.length} ไฟล์)`}>
      {images.length > 0 && (
        <div className={one ? "grid grid-cols-1" : "grid grid-cols-2 gap-3"}>
          {images.map((f, i) => (
            <figure key={f.id} className={`break-inside-avoid border border-gray-400 p-1.5 ${one ? "mx-auto w-[75%]" : ""}`}>
              <div className={`flex items-center justify-center bg-gray-50 ${one ? "h-[100mm]" : "h-[68mm]"}`}>
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img src={`/api/attachments/${f.id}`} alt={f.fileName} className="max-h-full max-w-full object-contain" />
              </div>
              <figcaption className="mt-1 truncate text-center text-[10px] text-gray-700">
                ภาพที่ {i + 1} · {f.fileName}
              </figcaption>
            </figure>
          ))}
        </div>
      )}
      {others.length > 0 && <p className="mt-2 text-[10.5px] text-gray-700">ไฟล์ PDF แนบ (เปิดพิมพ์แยก): {others.map((f) => f.fileName).join(", ")}</p>}
    </PrintSection>
  );
}
