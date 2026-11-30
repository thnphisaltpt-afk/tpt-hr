"use client";

import Link from "next/link";
import { useEffect, useMemo, useRef, useState } from "react";
import { cn } from "@/components/ui/cn";
import { Icon } from "@/components/ui/icon";
import { createGarage, isIssue, layoutGarage, type Bay, type Garage, type GVehicle } from "./garage-scene";

export interface GarageData {
  vehicles: GVehicle[];
}

const CHIP = "rounded-full bg-surface px-2 py-0.5 text-muted";
const STATE: Record<GVehicle["state"], { text: string; cls: string }> = {
  in: { text: "จอดอยู่ · พร้อมใช้", cls: "text-success" },
  out: { text: "ออกใช้งาน", cls: "text-sky-600 dark:text-sky-400" },
  late: { text: "เลยกำหนดคืน", cls: "text-danger" },
  repair: { text: "อยู่ระหว่างซ่อม", cls: "text-warning" },
};
const docCls = (s: GVehicle["doc"]) => (s === "overdue" ? "text-danger" : s === "soon" ? "text-warning" : "text-muted");
const dotClass = (v: GVehicle) =>
  v.state === "late" || v.doc === "overdue" ? "bg-red-500" : v.state === "repair" || v.doc === "soon" ? "bg-amber-500" : v.state === "out" ? "bg-sky-400" : "bg-slate-400";

/**
 * Garage map (v1.51): the car park in 3D — see garage-scene. Search by plate, model, department or driver flies to the
 * bay; clicking a vehicle opens a side panel with its trip, repair and document reminders, and links to act on them.
 */
export function GarageMap({ data }: { data: GarageData }) {
  const layout = useMemo(() => layoutGarage(data.vehicles), [data]);
  const stage = useRef<HTMLDivElement>(null);
  const canvas = useRef<HTMLCanvasElement>(null);
  const labels = useRef<HTMLDivElement>(null);
  const panelRef = useRef<HTMLElement>(null);
  const gr = useRef<Garage | null>(null);
  const [bay, setBay] = useState<Bay | null>(null);
  const [view, setView] = useState<"3d" | "2d">("3d");
  const [q, setQ] = useState("");
  const [sel, setSel] = useState(0);
  const [tour, setTour] = useState(-1);
  const [failed, setFailed] = useState(false);

  const issues = useMemo(() => layout.bays.filter((b) => isIssue(b.v)).sort((a, b) => rank(b.v) - rank(a.v)), [layout]);
  const totals = useMemo(() => {
    const vs = layout.bays.map((b) => b.v);
    return { n: vs.length, out: vs.filter((v) => v.state === "out" || v.state === "late").length, repair: vs.filter((v) => v.state === "repair").length, issues: issues.length };
  }, [layout, issues]);

  useEffect(() => {
    if (!canvas.current || !labels.current || !stage.current) return;
    let g: Garage;
    try {
      g = createGarage(canvas.current, labels.current, layout, { pick: (b) => (b ? setBay(b) : close()) });
    } catch {
      setFailed(true);
      return;
    }
    gr.current = g;
    const el = stage.current;
    const ro = new ResizeObserver(() => g.resize(el.clientWidth, el.clientHeight));
    ro.observe(el);
    g.resize(el.clientWidth, el.clientHeight);
    const theme = () => g.setTheme(document.documentElement.dataset.theme === "dark");
    theme();
    const mo = new MutationObserver(theme);
    mo.observe(document.documentElement, { attributes: true, attributeFilter: ["data-theme"] });
    return () => {
      ro.disconnect();
      mo.disconnect();
      g.dispose();
      gr.current = null;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [layout]);

  // keep the chosen bay clear of the panel (right side on wide screens, bottom sheet on phones)
  useEffect(() => {
    const g = gr.current, p = panelRef.current, st = stage.current;
    if (!g || !st) return;
    if (!bay || !p) return g.setInset(0, 0);
    const wide = st.clientWidth > 720;
    g.setInset(wide ? -(p.offsetWidth + 12) / 2 : 0, wide ? 0 : p.offsetHeight / 2);
  }, [bay]);

  function close() {
    setBay(null);
    gr.current?.select(-1);
  }
  function choose(b: Bay) {
    setBay(b);
    // let the panel render first so the camera can leave room for it
    requestAnimationFrame(() => gr.current?.select(b.idx));
  }

  const results = useMemo(() => {
    const t = q.trim().toLowerCase().replace(/\s+/g, " ");
    if (!t) return [];
    const flat = (s: string) => s.toLowerCase().replace(/\s+/g, "");
    return layout.bays
      .filter(({ v }) => flat(v.plate).includes(flat(t)) || [v.title, v.type, v.dept, v.trip?.driver ?? ""].some((s) => s.toLowerCase().includes(t)))
      .slice(0, 8);
  }, [q, layout]);

  if (failed) return <div className="rounded-xl border border-line bg-panel p-6 text-sm text-muted">เครื่องนี้แสดงภาพ 3 มิติไม่ได้ (ไม่รองรับ WebGL)</div>;
  if (!layout.bays.length) return <div className="rounded-xl border border-line bg-panel p-6 text-sm text-muted">ยังไม่มีรถในทะเบียน</div>;
  const v = bay?.v;

  return (
    <div className="grid gap-3">
      <div className="flex flex-wrap items-center gap-2">
        <div className="relative min-w-0 flex-[1_1_260px] sm:max-w-[420px]">
          <Icon name="search" size={16} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-muted" />
          <input
            className="input h-10 pl-9"
            placeholder="รถคันไหน? พิมพ์ทะเบียน รุ่น แผนก หรือชื่อคนขับ"
            value={q}
            onChange={(e) => {
              setQ(e.target.value);
              setSel(0);
            }}
            onKeyDown={(e) => {
              if (!results.length) return;
              if (e.key === "ArrowDown") (setSel((x) => Math.min(x + 1, results.length - 1)), e.preventDefault());
              else if (e.key === "ArrowUp") (setSel((x) => Math.max(x - 1, 0)), e.preventDefault());
              else if (e.key === "Enter") {
                const r = results[sel];
                setQ(r.v.plate);
                choose(r);
                (e.target as HTMLInputElement).blur();
              } else if (e.key === "Escape") setQ("");
            }}
            aria-label="ค้นหารถ"
          />
          {q.trim() && (
            <ul className="absolute inset-x-0 top-11 z-20 max-h-80 overflow-auto rounded-xl border border-line bg-panel p-1 shadow-pop" role="listbox">
              {results.length === 0 ? (
                <li className="px-3 py-2 text-sm text-muted">ไม่พบรถ</li>
              ) : (
                results.map((r, i) => (
                  <li
                    key={r.v.id}
                    role="option"
                    aria-selected={i === sel}
                    onMouseDown={(e) => {
                      e.preventDefault();
                      setQ(r.v.plate);
                      choose(r);
                    }}
                    className={cn("flex cursor-pointer items-center gap-2 rounded-lg px-2.5 py-1.5 text-sm", i === sel && "bg-brand-soft")}
                  >
                    <span className={cn("h-2 w-2 shrink-0 rounded-full", dotClass(r.v))} />
                    <span className="font-mono font-semibold">{r.v.plate}</span>
                    <span className="min-w-0 flex-1 truncate text-muted">{r.v.title}</span>
                    <span className="text-xs text-muted">{r.v.dept}</span>
                  </li>
                ))
              )}
            </ul>
          )}
        </div>
        <Seg value={view} onChange={(x) => (setView(x), gr.current?.setView(x))} options={[["3d", "3D"], ["2d", "ผังมุมบน"]]} label="มุมมอง" />
        <span className="ml-auto flex flex-wrap gap-1.5 text-xs">
          <span className={CHIP}>{totals.n} คัน</span>
          <span className={CHIP}>จอดอยู่ {totals.n - totals.out}</span>
          {totals.out > 0 && <span className={cn(CHIP, "text-sky-600 dark:text-sky-400")}>ออกใช้งาน {totals.out}</span>}
          {totals.repair > 0 && <span className={cn(CHIP, "text-warning")}>ซ่อม {totals.repair}</span>}
        </span>
      </div>

      <div ref={stage} className="wh-stage relative h-[70vh] min-h-[440px] touch-none overflow-hidden rounded-2xl border border-line">
        <canvas ref={canvas} className="absolute inset-0 block h-full w-full" aria-label="แผนที่โรงจอดรถแบบสามมิติ" />
        <div ref={labels} className="pointer-events-none absolute inset-0 overflow-hidden" />
        <p className="pointer-events-none absolute bottom-3.5 left-1/2 hidden -translate-x-1/2 whitespace-nowrap rounded-full bg-panel/80 px-3 py-0.5 text-[11.5px] text-muted md:block">
          ลากเพื่อเลื่อน · ล้อเมาส์หรือสองนิ้วเพื่อซูม · คลิกรถเพื่อดูข้อมูล
        </p>

        <div className={cn("absolute bottom-3 left-3 grid max-w-[calc(100%-90px)] gap-1.5 rounded-xl border border-line bg-panel/95 p-3 text-xs shadow-card", bay && "max-md:hidden")}>
          <Legend c="bg-white ring-1 ring-line" t="จอดอยู่ พร้อมใช้งาน" />
          <Legend c="border-2 border-sky-400 bg-sky-400/15" t="ออกใช้งาน (เหลือกรอบช่องจอด)" />
          <Legend c="border-2 border-red-500 bg-red-500/15" t="เลยกำหนดคืนรถ" />
          <Legend c="bg-amber-500" t="อยู่ระหว่างซ่อม" />
          <Legend c="rounded-full bg-amber-500" t="ภาษี พ.ร.บ. ประกัน หรือเช็กระยะใกล้ครบ (แดง = เลยกำหนด)" />
          {issues.length > 0 && (
            <button
              type="button"
              className="mt-0.5 rounded-lg border border-line bg-brand-soft px-2.5 py-1 text-left font-semibold hover:border-brand"
              onClick={() => {
                const n = (tour + 1) % issues.length;
                setTour(n);
                choose(issues[n]);
              }}
            >
              ไล่ดูคันที่ต้องดูแล {tour >= 0 ? `${tour + 1}/${issues.length}` : `(${issues.length} คัน)`} ›
            </button>
          )}
        </div>

        <div className={cn("absolute bottom-3 right-3 grid gap-1.5", bay && "max-md:hidden")}>
          <CtlBtn label="หมุนซ้าย" icon="chevronLeft" onClick={() => gr.current?.rotate(-1)} />
          <CtlBtn label="หมุนขวา" icon="chevronRight" onClick={() => gr.current?.rotate(1)} />
          <CtlBtn label="ซูมเข้า" text="+" onClick={() => gr.current?.zoomBy(1.4)} />
          <CtlBtn label="ซูมออก" text="−" onClick={() => gr.current?.zoomBy(1 / 1.4)} />
          <CtlBtn label="ดูทั้งโรงจอด" icon="home" onClick={() => gr.current?.fit()} />
        </div>

        {bay && v && (
          <aside
            ref={panelRef}
            className="absolute bottom-2 left-2 right-2 flex max-h-[56%] flex-col rounded-2xl border border-line bg-panel shadow-pop md:bottom-3 md:left-auto md:right-3 md:top-3 md:max-h-none md:w-[340px]"
            aria-label={`รถ ${v.plate}`}
          >
            <div className="grid gap-1.5 border-b border-line px-4 pb-3 pt-3.5">
              <div className="flex items-start gap-2">
                <div className="min-w-0">
                  <p className="font-mono text-xl font-semibold leading-tight">{v.plate}</p>
                  <p className="text-xs text-muted">{v.province}</p>
                </div>
                <button type="button" onClick={close} className="ml-auto rounded-lg border border-line p-1.5 text-muted hover:text-fg" aria-label="ปิดแผง">
                  <Icon name="close" size={15} />
                </button>
              </div>
              <p className="text-sm">
                {v.title || "-"}
                {v.type && <span className="text-muted"> · {v.type}</span>}
              </p>
              <div className="flex flex-wrap gap-1.5 text-xs">
                <span className={cn(CHIP, STATE[v.state].cls, "font-semibold")}>{STATE[v.state].text}</span>
                <span className={CHIP}>{v.dept}</span>
                {v.mileage != null && <span className={CHIP}>{v.mileage.toLocaleString("th-TH")} กม.</span>}
              </div>
            </div>
            <div className="scroll-thin grid min-h-0 content-start gap-3 overflow-y-auto px-4 py-3 text-sm">
              {v.trip && (
                <Section title="การเบิกรถตอนนี้">
                  <Link href={`/vehicle-trips/${v.trip.id}`} className="font-mono font-semibold text-brand hover:underline">
                    {v.trip.docNo}
                  </Link>
                  <Row k="คนขับ" val={v.trip.driver} />
                  {v.trip.dest && <Row k="ไปที่" val={v.trip.dest} />}
                  <Row k="ออกเมื่อ" val={v.trip.departText} />
                  {v.trip.returnText && <Row k="กำหนดคืน" val={v.trip.returnText} cls={v.state === "late" ? "text-danger font-semibold" : ""} />}
                </Section>
              )}
              {v.repair && (
                <Section title="งานซ่อมที่เปิดอยู่">
                  <Link href={`/maintenance/${v.repair.id}`} className="font-mono font-semibold text-brand hover:underline">
                    {v.repair.docNo}
                  </Link>
                  <Row k="อาการ" val={v.repair.symptom} />
                  <Row k="สถานะ" val={v.repair.status} cls="text-warning" />
                </Section>
              )}
              <Section title="ภาษี ประกัน และเช็กระยะ">
                {v.reminders.length ? (
                  v.reminders.map((r) => <Row key={r.label} k={r.label} val={r.text} cls={docCls(r.state)} />)
                ) : (
                  <span className="text-xs text-muted">ยังไม่ได้ใส่วันครบกำหนด</span>
                )}
              </Section>
            </div>
            <div className="flex flex-wrap gap-2 border-t border-line px-4 py-3">
              <Link href={`/vehicles/${v.id}`} className="rounded-lg border border-line px-3 py-1.5 text-xs font-semibold hover:border-brand hover:text-brand">
                เปิดหน้ารถ
              </Link>
              {v.state === "in" && (
                <Link href={`/vehicle-trips/new?vehicleId=${v.id}`} className="rounded-lg bg-brand px-3 py-1.5 text-xs font-semibold text-white hover:opacity-90">
                  เบิกรถคันนี้
                </Link>
              )}
            </div>
          </aside>
        )}
      </div>
    </div>
  );
}

const rank = (v: GVehicle) => (v.state === "late" ? 40 : 0) + (v.doc === "overdue" ? 30 : 0) + (v.state === "repair" ? 20 : 0) + (v.doc === "soon" ? 10 : 0);

function Section({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <section className="grid gap-1">
      <h3 className="text-[11px] font-semibold tracking-wide text-muted">{title}</h3>
      {children}
    </section>
  );
}
function Row({ k, val, cls }: { k: string; val: string; cls?: string }) {
  return (
    <div className="flex gap-3 text-[13px]">
      <span className="w-20 shrink-0 text-muted">{k}</span>
      <span className={cn("min-w-0 flex-1", cls)}>{val}</span>
    </div>
  );
}
function Seg<T extends string>({ value, onChange, options, label }: { value: T; onChange: (v: T) => void; options: [T, string][]; label: string }) {
  return (
    <div className="inline-flex rounded-lg border border-line bg-panel p-0.5" role="group" aria-label={label}>
      {options.map(([v, t]) => (
        <button key={v} type="button" aria-pressed={value === v} onClick={() => onChange(v)} className={cn("rounded-md px-3 py-1 text-[13px]", value === v ? "bg-brand font-semibold text-white" : "text-muted hover:text-fg")}>
          {t}
        </button>
      ))}
    </div>
  );
}
function Legend({ c, t }: { c: string; t: string }) {
  return (
    <span className="flex items-center gap-2">
      <span className={cn("h-3.5 w-3.5 shrink-0 rounded", c)} />
      {t}
    </span>
  );
}
function CtlBtn({ label, icon, text, onClick }: { label: string; icon?: string; text?: string; onClick: () => void }) {
  return (
    <button type="button" onClick={onClick} title={label} aria-label={label} className="grid h-9 w-9 place-items-center rounded-lg border border-line bg-panel text-lg leading-none text-fg shadow-card hover:border-brand hover:text-brand">
      {icon ? <Icon name={icon} size={16} /> : text}
    </button>
  );
}
