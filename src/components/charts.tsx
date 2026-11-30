"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { cn } from "@/components/ui/cn";
import { fmtMoney, fmtNumber } from "@/lib/format";

export type MeterTone = "brand" | "warning" | "danger" | "success" | "idle";

export interface Datum {
  label: string;
  /** Long label for tooltips/table (e.g. full month name). */
  fullLabel?: string;
  value: number;
  href?: string;
  /** Extra tooltip lines. */
  detail?: string[];
  /** Stacked columns: one value per series, bottom to top (they sum to `value`). */
  parts?: number[];
  /** BarList meters: severity carried by the fill (the row's own label still names the state). */
  tone?: MeterTone;
}

/** A chart series: its name (legend, tooltip, table) and fill, e.g. "rgb(var(--series-1))". */
export interface Series {
  label: string;
  color: string;
}

const FILL: Record<MeterTone, string> = { brand: "bg-brand", warning: "bg-warning", danger: "bg-danger", success: "bg-success", idle: "bg-idle" };

const fmt = (kind: "money" | "number", v: number) => (kind === "money" ? fmtMoney(v) : fmtNumber(v));

/** Axis ticks: compact from 1,000 up (0 / 2.5K / 5K / 1.2M). */
const compact = (v: number) => (v >= 1_000_000 ? `${fmtNumber(v / 1_000_000, 1)}M` : v >= 1000 ? `${fmtNumber(v / 1000, 1)}K` : fmtNumber(v));

/** Round the axis maximum up to a readable step so gridlines land on clean values. */
function niceMax(v: number) {
  if (v <= 0) return 1;
  const pow = 10 ** Math.floor(Math.log10(v));
  const n = v / pow;
  return (n <= 1 ? 1 : n <= 2 ? 2 : n <= 2.5 ? 2.5 : n <= 5 ? 5 : 10) * pow;
}

/** Rendered width of a box, so SVG text is drawn at its real pixel size instead of being scaled with the chart. */
function useWidth<T extends HTMLElement>(fallback: number) {
  const ref = useRef<T>(null);
  const [width, setWidth] = useState(fallback);
  useEffect(() => {
    const el = ref.current;
    if (!el || typeof ResizeObserver === "undefined") return;
    const ro = new ResizeObserver(([entry]) => setWidth(Math.max(160, Math.round(entry.contentRect.width))));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  return [ref, width] as const;
}

/** Column with a 4px rounded data end and a square base on the baseline. */
const columnPath = (x: number, top: number, w: number, h: number, r: number) =>
  r > 0
    ? `M${x},${top + h} V${top + r} Q${x},${top} ${x + r},${top} H${x + w - r} Q${x + w},${top} ${x + w},${top + r} V${top + h} Z`
    : `M${x},${top + h} V${top} H${x + w} V${top + h} Z`;

export function Legend({ series }: { series: Series[] }) {
  return (
    <ul className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-muted">
      {series.map((s) => (
        <li key={s.label} className="flex items-center gap-1.5">
          <span className="h-2.5 w-2.5 rounded-[3px]" style={{ background: s.color }} aria-hidden="true" />
          {s.label}
        </li>
      ))}
    </ul>
  );
}

/**
 * Vertical columns over time. One series → one hue and no legend (the card title names it); with `series`
 * the columns stack bottom-to-top with a 2px gap between segments and a legend above.
 * Hover or keyboard focus shows a tooltip; a click opens the detail. A table view is always available below.
 */
export function ColumnChart({
  data,
  kind,
  height = 220,
  ariaLabel,
  series,
  highlight,
}: {
  data: Datum[];
  kind: "money" | "number";
  height?: number;
  ariaLabel: string;
  series?: Series[];
  /** Index of the period the page is about (e.g. the selected month): full colour, the rest de-emphasised. */
  highlight?: number;
}) {
  const router = useRouter();
  const [hover, setHover] = useState<number | null>(null);
  const [box, W] = useWidth<HTMLDivElement>(640);
  const H = height;
  const stacked = !!series && series.length > 1;
  const max = niceMax(Math.max(...data.map((d) => d.value), 0));
  const pad = { top: 10, right: 6, bottom: 26, left: 44 };
  const innerW = W - pad.left - pad.right;
  const innerH = H - pad.top - pad.bottom;
  const base = pad.top + innerH;
  const slot = innerW / Math.max(1, data.length);
  const barW = Math.max(6, Math.min(24, slot * 0.56));
  const y = (v: number) => base - (v / max) * innerH;
  const ticks = [0, 0.25, 0.5, 0.75, 1].map((t) => t * max);
  const h = hover != null ? data[hover] : null;
  const empty = data.every((d) => d.value === 0);
  const open = (d: Datum) => d.href && router.push(d.href);
  // Narrow charts label every 2nd/3rd column (counted back from the latest), so axis text never collides.
  const every = slot < 30 ? 3 : slot < 40 ? 2 : 1;
  const labelled = (i: number) => (data.length - 1 - i) % every === 0 || i === hover;

  return (
    <div>
      {stacked && (
        <div className="mb-2">
          <Legend series={series} />
        </div>
      )}
      <div ref={box} className="relative">
        <svg width={W} height={H} viewBox={`0 0 ${W} ${H}`} className="block max-w-full" role="group" aria-label={ariaLabel} onMouseLeave={() => setHover(null)}>
          {ticks.map((t) => (
            <g key={t}>
              <line x1={pad.left} x2={W - pad.right} y1={y(t)} y2={y(t)} stroke={t === 0 ? "rgb(var(--line-strong))" : "rgb(var(--line))"} strokeWidth={1} shapeRendering="crispEdges" />
              <text x={pad.left - 8} y={y(t)} dy="0.32em" textAnchor="end" fontSize={11} fill="rgb(var(--muted))" className="tabular">
                {kind === "money" ? compact(t) : fmtNumber(t)}
              </text>
            </g>
          ))}
          {data.map((d, i) => {
            const cx = pad.left + slot * i + slot / 2;
            const x0 = cx - barW / 2;
            const opacity = hover != null ? (hover === i ? 1 : 0.35) : highlight != null ? (highlight === i ? 1 : 0.55) : 1;
            const parts = stacked ? (d.parts ?? [d.value]) : [d.value];
            let acc = 0;
            const segs = parts
              .map((p, s) => {
                const from = acc;
                acc += p;
                return { s, from, to: acc, p };
              })
              .filter((sg) => sg.p > 0);
            const topIdx = segs.length - 1;
            const strong = hover === i || (hover == null && highlight === i);
            return (
              <g key={i}>
                <g className="anim-grow-y" style={{ animationDelay: `${i * 28}ms`, opacity, transition: "opacity 150ms ease-out" }}>
                  {segs.map((sg, k) => {
                    // 2px surface gap between stacked segments (taken from the lower one).
                    const top = y(sg.to) + (k < topIdx ? 2 : 0);
                    const hgt = y(sg.from) - top;
                    if (hgt <= 0.5) return null;
                    const r = k === topIdx ? Math.min(4, barW / 2, hgt) : 0;
                    const color = stacked ? series![sg.s].color : "rgb(var(--series-1))";
                    return <path key={k} d={columnPath(x0, top, barW, hgt, r)} fill={color} />;
                  })}
                </g>
                {labelled(i) && (
                  <text x={cx} y={H - 8} textAnchor="middle" fontSize={11} fontWeight={strong ? 600 : 400} fill={strong ? "rgb(var(--fg))" : "rgb(var(--muted))"}>
                    {d.label}
                  </text>
                )}
                {/* Hit target: the whole column slot, larger than the bar; focusable when it opens something. */}
                <rect
                  x={pad.left + slot * i}
                  y={pad.top}
                  width={slot}
                  height={innerH + pad.bottom}
                  fill="transparent"
                  className={cn("outline-none", d.href && "cursor-pointer")}
                  tabIndex={d.href ? 0 : -1}
                  role={d.href ? "link" : undefined}
                  aria-label={`${d.fullLabel ?? d.label}: ${fmt(kind, d.value)}`}
                  onMouseEnter={() => setHover(i)}
                  onFocus={() => setHover(i)}
                  onBlur={() => setHover(null)}
                  onClick={() => open(d)}
                  onKeyDown={(e) => e.key === "Enter" && open(d)}
                />
              </g>
            );
          })}
        </svg>
        {empty && <p className="pointer-events-none absolute inset-x-0 top-1/3 text-center text-sm text-muted">ยังไม่มีข้อมูลในช่วงนี้</p>}
        {h && hover != null && (
          <div
            className="animate-pop pointer-events-none absolute top-1 z-10 min-w-[11rem] -translate-x-1/2 rounded-lg border border-line bg-panel px-3 py-2 text-xs shadow-pop"
            style={{ left: Math.min(Math.max(pad.left + slot * hover + slot / 2, 96), W - 96) }}
          >
            <p className="font-semibold text-fg">{h.fullLabel ?? h.label}</p>
            <p className="mt-0.5 text-[13px] font-bold tabular-nums text-fg">
              {fmt(kind, h.value)}
              {kind === "money" && <span className="ml-1 text-[11px] font-normal text-muted">บาท</span>}
            </p>
            {stacked && h.parts && (
              <ul className="mt-1.5 space-y-0.5 border-t border-line pt-1.5">
                {series!.map((s, k) => (
                  <li key={s.label} className="flex items-center justify-between gap-3">
                    <span className="flex items-center gap-1.5 text-muted">
                      <span className="h-2 w-2 rounded-[2px]" style={{ background: s.color }} aria-hidden="true" />
                      {s.label}
                    </span>
                    <span className="tabular-nums text-fg">{fmt(kind, h.parts![k] ?? 0)}</span>
                  </li>
                ))}
              </ul>
            )}
            {h.detail?.map((l) => (
              <p key={l} className="text-muted">
                {l}
              </p>
            ))}
            {h.href && <p className="mt-1 font-medium text-brand">คลิกเพื่อดูรายละเอียด</p>}
          </div>
        )}
      </div>
      <details className="group/tbl mt-2 text-sm">
        <summary className="inline-flex cursor-pointer list-none items-center gap-1 text-xs font-medium text-muted hover:text-fg [&::-webkit-details-marker]:hidden">
          <span className="group-open/tbl:hidden">ดูเป็นตาราง</span>
          <span className="hidden group-open/tbl:inline">ซ่อนตาราง</span>
        </summary>
        <div className="scroll-thin mt-2 overflow-x-auto rounded-md border border-line">
          <table className="w-full text-xs">
            <thead className="bg-surface text-muted">
              <tr>
                <th className="px-3 py-1.5 text-left font-semibold">ช่วงเวลา</th>
                {stacked && series!.map((s) => <th key={s.label} className="whitespace-nowrap px-3 py-1.5 text-right font-semibold">{s.label}</th>)}
                <th className="px-3 py-1.5 text-right font-semibold">รวม</th>
                {!stacked && data.some((d) => d.detail?.length) && <th className="px-3 py-1.5 text-left font-semibold">รายละเอียด</th>}
              </tr>
            </thead>
            <tbody>
              {data.map((d) => (
                <tr key={d.fullLabel ?? d.label} className="border-t border-line/70">
                  <td className="whitespace-nowrap px-3 py-1.5">{d.href ? <Link href={d.href} className="hover:text-brand">{d.fullLabel ?? d.label}</Link> : (d.fullLabel ?? d.label)}</td>
                  {stacked && series!.map((s, k) => <td key={s.label} className="px-3 py-1.5 text-right">{fmt(kind, d.parts?.[k] ?? 0)}</td>)}
                  <td className="px-3 py-1.5 text-right font-medium">{fmt(kind, d.value)}</td>
                  {!stacked && data.some((x) => x.detail?.length) && <td className="px-3 py-1.5 text-muted">{d.detail?.join(" · ")}</td>}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </details>
    </div>
  );
}

/**
 * Horizontal bars for counts per category (status). Every bar carries its label and value as text,
 * so the chart doubles as its own table; rows are links to the filtered list.
 */
export function BarList({ data, total, max: fixedMax, suffix }: { data: Datum[]; total?: number; max?: number; suffix?: string }) {
  // A fixed scale (e.g. 100 for percentages) keeps bar length honest; otherwise scale to the largest value.
  const max = fixedMax ?? Math.max(...data.map((d) => d.value), 1);
  if (data.length === 0) return <p className="py-6 text-center text-sm text-muted">ยังไม่มีข้อมูล</p>;
  return (
    <ul className="space-y-1">
      {data.map((d, i) => {
        const pct = Math.min(100, Math.max((d.value / max) * 100, d.value ? 2 : 0));
        const inner = (
          <>
            <span className="flex items-baseline justify-between gap-3 text-[13px]">
              <span className="min-w-0 truncate text-fg/90">{d.label}</span>
              <span className="shrink-0 font-semibold tabular-nums text-fg">
                {fmtNumber(d.value)}
                {suffix}
                {total ? <span className="ml-1 text-[11px] font-normal text-muted">({Math.round((d.value / total) * 100)}%)</span> : null}
              </span>
            </span>
            <span className="mt-1.5 block h-1.5 overflow-hidden rounded-full bg-surface-2" aria-hidden="true">
              <span className={cn("anim-grow-x block h-full rounded-full transition-colors", FILL[d.tone ?? "brand"], !d.tone && "group-hover:bg-brand-hover")} style={{ width: `${pct}%`, animationDelay: `${i * 60}ms` }} />
            </span>
          </>
        );
        return (
          <li key={d.label}>
            {d.href ? (
              <Link href={d.href} className="group block rounded-md px-2 py-1.5 transition-colors hover:bg-surface" title={`${d.label}: ${fmtNumber(d.value)} — คลิกเพื่อดูรายการ`}>
                {inner}
              </Link>
            ) : (
              <div className="px-2 py-1.5">{inner}</div>
            )}
          </li>
        );
      })}
    </ul>
  );
}

/** 12-point trend line: the history in the de-emphasis grey, the current period as an orange end dot. */
export function Sparkline({ values, height = 44, ariaLabel }: { values: number[]; height?: number; ariaLabel: string }) {
  const [box, W] = useWidth<HTMLDivElement>(200);
  const n = values.length;
  if (n < 2) return null;
  const max = Math.max(...values, 0) || 1;
  const px = 5;
  const py = 6;
  const x = (i: number) => px + (i / (n - 1)) * (W - px * 2);
  const y = (v: number) => py + (1 - v / max) * (height - py * 2);
  const line = values.map((v, i) => `${i ? "L" : "M"}${x(i).toFixed(1)},${y(v).toFixed(1)}`).join(" ");
  const area = `${line} L${x(n - 1).toFixed(1)},${height - py} L${x(0).toFixed(1)},${height - py} Z`;
  return (
    <div ref={box} className="w-full">
      <svg width={W} height={height} viewBox={`0 0 ${W} ${height}`} role="img" aria-label={ariaLabel} className="block max-w-full overflow-visible">
        <path d={area} fill="rgb(var(--muted) / 0.08)" />
        <path d={line} pathLength={1} className="anim-draw" fill="none" stroke="rgb(var(--muted) / 0.7)" strokeWidth={2} strokeLinejoin="round" strokeLinecap="round" />
        <circle cx={x(n - 1)} cy={y(values[n - 1])} r={4.5} fill="rgb(var(--brand))" stroke="rgb(var(--panel))" strokeWidth={2} />
      </svg>
    </div>
  );
}

/**
 * Part-to-whole meter: one 100% bar split into a few states (2px gaps between them), with a legend that
 * names each state, its count and share — so colour never carries the meaning alone.
 */
export function SegmentMeter({
  segments,
  total,
  ariaLabel,
}: {
  segments: { label: string; value: number; tone: MeterTone; href?: string }[];
  total: number;
  ariaLabel: string;
}) {
  return (
    <div>
      <div className="flex h-3 w-full gap-[2px] overflow-hidden rounded-full bg-surface-2" role="img" aria-label={ariaLabel}>
        {segments
          .filter((s) => s.value > 0)
          .map((s, i) => (
            <span key={s.label} className={cn("anim-grow-x h-full first:rounded-l-full last:rounded-r-full", FILL[s.tone])} style={{ width: `${(s.value / total) * 100}%`, animationDelay: `${i * 90}ms` }} />
          ))}
      </div>
      <ul className="mt-3 grid grid-cols-1 gap-1 sm:grid-cols-3">
        {segments.map((s) => {
          const body = (
            <>
              <span className="flex items-start gap-1.5 text-[12px] leading-tight text-muted">
                <span className={cn("mt-[3px] h-2 w-2 shrink-0 rounded-[2px]", FILL[s.tone])} aria-hidden="true" />
                <span>{s.label}</span>
              </span>
              <span className="mt-0.5 block text-[15px] font-semibold text-fg">
                {fmtNumber(s.value)}
                <span className="ml-1 text-[11px] font-normal text-muted">{total ? Math.round((s.value / total) * 100) : 0}%</span>
              </span>
            </>
          );
          return (
            <li key={s.label}>
              {s.href ? (
                <Link href={s.href} className="block rounded-md px-2 py-1.5 transition-colors hover:bg-surface">
                  {body}
                </Link>
              ) : (
                <div className="px-2 py-1.5">{body}</div>
              )}
            </li>
          );
        })}
      </ul>
    </div>
  );
}
