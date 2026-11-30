"use client";

import { useEffect, useId, useRef, useState } from "react";
import { fmtMoney } from "@/lib/format";

export function ExpenseTrend({ data }: { data: { label: string; fullLabel: string; value: number; href: string }[] }) {
  const ref = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(360);
  const id = useId().replace(/:/g, "");
  useEffect(() => {
    const box = ref.current;
    if (!box) return;
    const observer = new ResizeObserver(([entry]) => setWidth(Math.max(240, entry.contentRect.width)));
    observer.observe(box);
    return () => observer.disconnect();
  }, []);
  const height = 207, left = 44, right = width - 15, top = 22, bottom = 164;
  const rawMax = Math.max(...data.map(d => d.value), 0);
  const power = 10 ** Math.floor(Math.log10(rawMax || 1));
  const maximum = rawMax ? Math.ceil(rawMax / power / 2) * power * 2 : 1;
  const points = data.map((d, i) => ({ x: left + (right - left) * i / Math.max(1, data.length - 1), y: bottom - d.value / maximum * (bottom - top) }));
  const path = points.map((p, i) => `${i ? "L" : "M"}${p.x},${p.y}`).join(" ");
  const compact = (v: number) => v >= 1e6 ? `${+(v / 1e6).toFixed(1)}M` : v >= 1e3 ? `${+(v / 1e3).toFixed(1)}K` : `${+v.toFixed(1)}`;
  return <div ref={ref} className="expense-trend">
    <svg width="100%" height={height} viewBox={`0 0 ${width} ${height}`} role="img" aria-labelledby={`${id}-title`}>
      <title id={`${id}-title`}>แนวโน้มค่าใช้จ่าย 6 เดือน หน่วยบาท</title>
      <defs><linearGradient id={`${id}-fill`} x1="0" y1="0" x2="0" y2="1"><stop offset="0" stopColor="rgb(var(--brand))" stopOpacity=".17"/><stop offset="1" stopColor="rgb(var(--brand))" stopOpacity="0"/></linearGradient></defs>
      {[0, 1, 2, 3, 4].map(i => { const y = bottom - (bottom - top) * i / 4; return <g key={i}><line x1={left} x2={right} y1={y} y2={y} stroke="rgb(var(--line))" strokeWidth="1"/><text x={left - 9} y={y + 4} textAnchor="end" fill="rgb(var(--muted))" fontSize="11">{compact(maximum * i / 4)}</text></g>; })}
      {!!points.length && <path d={`${path} L${right},${bottom} L${left},${bottom} Z`} fill={`url(#${id}-fill)`}/>}
      <path d={path} fill="none" stroke="rgb(var(--brand))" strokeWidth="2.3" strokeLinejoin="round"/>
      {data.map((d, i) => <g key={d.fullLabel}>
        <a href={d.href} aria-label={`${d.fullLabel}: ${fmtMoney(d.value)} บาท ดูรายละเอียด`}><circle cx={points[i].x} cy={points[i].y} r="13" fill="transparent"/><circle cx={points[i].x} cy={points[i].y} r="3.6" fill="rgb(var(--panel))" stroke="rgb(var(--brand))" strokeWidth="2"/><title>{`${d.fullLabel}: ${fmtMoney(d.value)} บาท`}</title></a>
        <text x={points[i].x} y={bottom + 22} textAnchor={i === 0 ? "start" : i === data.length - 1 ? "end" : "middle"} fill="rgb(var(--muted))" fontSize="11">{d.label}</text>
      </g>)}
    </svg>
    <details className="chart-data"><summary>ดูข้อมูลเป็นตาราง</summary><table className="w-full text-xs"><caption className="sr-only">ค่าใช้จ่ายรายเดือน หน่วยบาท</caption><thead><tr><th scope="col" className="text-left">เดือน</th><th scope="col" className="text-right">บาท</th></tr></thead><tbody>{data.map(d => <tr key={d.fullLabel}><td>{d.fullLabel}</td><td className="text-right tabular-nums">{fmtMoney(d.value)}</td></tr>)}</tbody></table></details>
  </div>;
}
