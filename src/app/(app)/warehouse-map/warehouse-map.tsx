"use client";

import Link from "next/link";
import { useEffect, useMemo, useRef, useState } from "react";
import { cn } from "@/components/ui/cn";
import { Icon } from "@/components/ui/icon";
import { createWarehouse, layoutWarehouse, type Rack, type Slot, type Warehouse, type WhItem, type WhZone } from "./warehouse-scene";

export interface MapData {
  zones: WhZone[];
  items: WhItem[];
}

const CHIP = "rounded-full bg-surface px-2 py-0.5 text-muted";
const LEVEL = ["ชั้นล่าง", "ชั้นกลาง", "ชั้นบน"];
const dotClass = (s: WhItem["state"]) =>
  s === "out" || s === "bad" ? "bg-red-500" : s === "low" || s === "repair" ? "bg-amber-500" : s === "loan" ? "bg-sky-400" : "bg-slate-400";

/**
 * Warehouse map (v1.49): a clean 3D miniature of the stores — see warehouse-scene. Search ("ถุงมืออยู่ไหน") flies to
 * the rack and draws the route from the door; clicking a rack lists what is on it in a side panel with links to the
 * material or equipment page.
 */
export function WarehouseMap({ data }: { data: MapData }) {
  const layout = useMemo(() => layoutWarehouse(data.zones, data.items), [data]);
  const stage = useRef<HTMLDivElement>(null);
  const canvas = useRef<HTMLCanvasElement>(null);
  const labels = useRef<HTMLDivElement>(null);
  const panelRef = useRef<HTMLElement>(null);
  const wh = useRef<Warehouse | null>(null);
  const [rack, setRack] = useState<Rack | null>(null);
  const [slot, setSlot] = useState<Slot | null>(null);
  const [route, setRoute] = useState(false);
  const [view, setView] = useState<"3d" | "2d">("3d");
  const [mode, setMode] = useState<"status" | "heat">("status");
  const [q, setQ] = useState("");
  const [sel, setSel] = useState(0);
  const [tour, setTour] = useState(-1);
  const [failed, setFailed] = useState(false);

  const slots = useMemo(() => layout.racks.flatMap((r, ri) => r.slots.filter((s) => s.item).map((s) => ({ ri, s, it: s.item! }))), [layout]);
  const problems = useMemo(
    () => layout.racks.map((r, ri) => ({ r, ri })).filter(({ r }) => r.out || r.low).sort((a, b) => b.r.out * 10 + b.r.low - (a.r.out * 10 + a.r.low)),
    [layout],
  );
  const totals = useMemo(() => ({ n: slots.length, low: slots.filter((x) => x.it.state === "low" || x.it.state === "repair").length, out: slots.filter((x) => x.it.state === "out" || x.it.state === "bad").length }), [slots]);

  useEffect(() => {
    if (!canvas.current || !labels.current || !stage.current) return;
    let w: Warehouse;
    try {
      w = createWarehouse(canvas.current, labels.current, layout, {
        pick: (r, s) => {
          if (!r) {
            close();
            return;
          }
          setRack(r);
          setSlot(s);
        },
        zone: () => {},
      });
    } catch {
      setFailed(true);
      return;
    }
    wh.current = w;
    const el = stage.current;
    const ro = new ResizeObserver(() => w.resize(el.clientWidth, el.clientHeight));
    ro.observe(el);
    w.resize(el.clientWidth, el.clientHeight);
    const theme = () => w.setTheme(document.documentElement.dataset.theme === "dark");
    theme();
    const mo = new MutationObserver(theme);
    mo.observe(document.documentElement, { attributes: true, attributeFilter: ["data-theme"] });
    return () => {
      ro.disconnect();
      mo.disconnect();
      w.dispose();
      wh.current = null;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [layout]);

  // keep the chosen rack clear of the panel (right side on wide screens, bottom sheet on phones)
  useEffect(() => {
    const w = wh.current, p = panelRef.current, st = stage.current;
    if (!w || !st) return;
    if (!rack || !p) return w.setInset(0, 0);
    const wide = st.clientWidth > 720;
    w.setInset(wide ? -(p.offsetWidth + 12) / 2 : 0, wide ? 0 : p.offsetHeight / 2);
  }, [rack]);

  // the chosen item scrolls into view in the panel
  useEffect(() => {
    if (slot) panelRef.current?.querySelector("[data-on]")?.scrollIntoView({ block: "nearest" });
  }, [slot, rack]);

  function close() {
    setRack(null);
    setSlot(null);
    setRoute(false);
    wh.current?.select(-1, null);
  }
  function choose(ri: number, s: Slot | null, withRoute = false) {
    const r = layout.racks[ri];
    setRack(r);
    setSlot(s);
    // let the panel render first so the camera can leave room for it
    requestAnimationFrame(() => {
      wh.current?.select(ri, s);
      if (withRoute) wh.current?.showRoute(ri);
      else wh.current?.hideRoute();
      setRoute(withRoute);
    });
  }

  const results = useMemo(() => {
    const t = q.trim().replace(/\s*อยู่(ที่)?ไหน\??$/, "").toLowerCase();
    if (!t) return [];
    const words = t.split(/\s+/);
    return slots
      .filter(({ it, s }) => words.every((w) => it.name.toLowerCase().includes(w)) || it.code.toLowerCase().includes(t) || s.loc.toLowerCase().includes(t))
      .slice(0, 8);
  }, [q, slots]);

  const rackIndex = rack ? layout.racks.indexOf(rack) : -1;
  if (failed)
    return <div className="rounded-xl border border-line bg-panel p-6 text-sm text-muted">เครื่องนี้แสดงภาพ 3 มิติไม่ได้ (ไม่รองรับ WebGL)</div>;

  return (
    <div className="grid gap-3">
      <div className="flex flex-wrap items-center gap-2">
        <div className="relative min-w-0 flex-[1_1_260px] sm:max-w-[420px]">
          <Icon name="search" size={16} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-muted" />
          <input
            className="input h-10 pl-9"
            placeholder="ของอยู่ไหน? พิมพ์ชื่อหรือรหัส เช่น ถุงมือ"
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
                setQ(r.it.name);
                choose(r.ri, r.s, true);
                (e.target as HTMLInputElement).blur();
              } else if (e.key === "Escape") setQ("");
            }}
            aria-label="ค้นหาของในคลัง"
          />
          {q.trim() && (
            <ul className="absolute inset-x-0 top-11 z-20 max-h-80 overflow-auto rounded-xl border border-line bg-panel p-1 shadow-pop" role="listbox">
              {results.length === 0 ? (
                <li className="px-3 py-2 text-sm text-muted">ไม่พบในคลัง</li>
              ) : (
                results.map((r, i) => (
                  <li
                    key={r.it.id}
                    role="option"
                    aria-selected={i === sel}
                    onMouseDown={(e) => {
                      e.preventDefault();
                      setQ(r.it.name);
                      choose(r.ri, r.s, true);
                    }}
                    className={cn("flex cursor-pointer items-center gap-2 rounded-lg px-2.5 py-1.5 text-sm", i === sel && "bg-brand-soft")}
                  >
                    <span className={cn("h-2 w-2 shrink-0 rounded-full", dotClass(r.it.state))} />
                    <span className="min-w-0 flex-1 truncate">{r.it.name}</span>
                    <span className="font-mono text-xs text-muted">{r.s.loc}</span>
                  </li>
                ))
              )}
            </ul>
          )}
        </div>
        <Seg value={view} onChange={(v) => (setView(v), wh.current?.setView(v))} options={[["3d", "3D"], ["2d", "ผังมุมบน"]]} label="มุมมอง" />
        <Seg value={mode} onChange={(m) => (setMode(m), wh.current?.setMode(m))} options={[["status", "สถานะ"], ["heat", "ความถี่การเบิก"]]} label="ระบายสีตาม" />
        <span className="ml-auto flex flex-wrap gap-1.5 text-xs">
          <span className={CHIP}>{totals.n} รายการ</span>
          {totals.low > 0 && <span className={cn(CHIP, "text-warning")}>เฝ้าระวัง {totals.low}</span>}
          {totals.out > 0 && <span className={cn(CHIP, "text-danger")}>มีปัญหา {totals.out}</span>}
        </span>
      </div>

      <div ref={stage} className="wh-stage relative h-[70vh] min-h-[440px] touch-none overflow-hidden rounded-2xl border border-line">
        <canvas ref={canvas} className="absolute inset-0 block h-full w-full" aria-label="แผนที่คลังแบบสามมิติ" />
        <div ref={labels} className="pointer-events-none absolute inset-0 overflow-hidden" />
        <p className="pointer-events-none absolute bottom-3.5 left-1/2 hidden -translate-x-1/2 whitespace-nowrap rounded-full bg-panel/80 px-3 py-0.5 text-[11.5px] text-muted md:block">
          ลากเพื่อเลื่อน · ล้อเมาส์หรือสองนิ้วเพื่อซูม · คลิกชั้นวางเพื่อดูของ
        </p>

        <div className={cn("absolute bottom-3 left-3 grid max-w-[calc(100%-90px)] gap-1.5 rounded-xl border border-line bg-panel/95 p-3 text-xs shadow-card", rack && "max-md:hidden")}>
          {mode === "status" ? (
            <>
              <Legend c="bg-white ring-1 ring-line" t="ปกติ · กล่องยิ่งสูง ของยิ่งเยอะ" />
              <Legend c="bg-amber-500" t="ใกล้หมด / อยู่ระหว่างซ่อม" />
              <Legend c="bg-red-500" t="หมด / ไม่พร้อมใช้งาน" />
              <Legend c="bg-sky-400" t="อุปกรณ์ถูกยืมออกไป" />
              {problems.length > 0 && (
                <button
                  type="button"
                  className="mt-0.5 rounded-lg border border-line bg-brand-soft px-2.5 py-1 text-left font-semibold hover:border-brand"
                  onClick={() => {
                    const n = (tour + 1) % problems.length;
                    setTour(n);
                    const { r, ri } = problems[n];
                    choose(ri, r.slots.find((s) => s.item && (s.item.state === "out" || s.item.state === "bad")) ?? r.slots.find((s) => s.item && (s.item.state === "low" || s.item.state === "repair")) ?? null);
                  }}
                >
                  ไล่ดูจุดที่มีปัญหา {tour >= 0 ? `${tour + 1}/${problems.length}` : `(${problems.length} ชั้น)`} ›
                </button>
              )}
            </>
          ) : (
            <>
              <span>จำนวนครั้งที่เบิกวัสดุ 30 วันล่าสุด</span>
              <span className="h-2.5 rounded-full bg-gradient-to-r from-[#e1e9fa] to-[#1e3fae]" />
              <span className="flex justify-between text-muted">
                <span>น้อย</span>
                <span>บ่อย</span>
              </span>
            </>
          )}
        </div>

        <div className={cn("absolute bottom-3 right-3 grid gap-1.5", rack && "max-md:hidden")}>
          <CtlBtn label="หมุนซ้าย" icon="chevronLeft" onClick={() => wh.current?.rotate(-1)} />
          <CtlBtn label="หมุนขวา" icon="chevronRight" onClick={() => wh.current?.rotate(1)} />
          <CtlBtn label="ซูมเข้า" text="+" onClick={() => wh.current?.zoomBy(1.4)} />
          <CtlBtn label="ซูมออก" text="−" onClick={() => wh.current?.zoomBy(1 / 1.4)} />
          <CtlBtn label="ดูทั้งคลัง" icon="home" onClick={() => wh.current?.fit()} />
        </div>

        {rack && (
          <aside
            ref={panelRef}
            className="absolute bottom-2 left-2 right-2 flex max-h-[56%] flex-col rounded-2xl border border-line bg-panel shadow-pop md:bottom-3 md:left-auto md:right-3 md:top-3 md:max-h-none md:w-[340px]"
            aria-label={`ชั้นวาง ${rack.code}`}
          >
            <div className="grid gap-2 border-b border-line px-4 pb-2.5 pt-3.5">
              <div className="flex items-start gap-2">
                <div>
                  <p className="font-mono text-xl font-semibold leading-tight">{rack.code}</p>
                  <p className="text-xs text-muted">{layout.zones[rack.zone].name}</p>
                </div>
                <button type="button" onClick={close} className="ml-auto rounded-lg border border-line p-1.5 text-muted hover:text-fg" aria-label="ปิดแผง">
                  <Icon name="close" size={15} />
                </button>
              </div>
              <div className="flex flex-wrap gap-1.5 text-xs">
                <span className={CHIP}>{rack.slots.filter((s) => s.item).length} รายการ</span>
                {rack.low > 0 && <span className={cn(CHIP, "text-warning")}>เฝ้าระวัง {rack.low}</span>}
                {rack.out > 0 && <span className={cn(CHIP, "text-danger")}>มีปัญหา {rack.out}</span>}
              </div>
              <button
                type="button"
                aria-pressed={route}
                onClick={() => {
                  if (route) wh.current?.hideRoute();
                  else wh.current?.showRoute(rackIndex);
                  setRoute(!route);
                }}
                className={cn("justify-self-start rounded-lg border border-brand px-3 py-1 text-xs font-semibold", route ? "bg-brand text-white" : "text-brand")}
              >
                เส้นทางจากประตู
              </button>
            </div>
            <div className="scroll-thin grid min-h-0 gap-2 overflow-y-auto px-2.5 py-2">
              {[2, 1, 0].map((lv) => (
                <section key={lv}>
                  <h3 className="mx-1.5 mb-1 mt-1 text-[11px] font-semibold tracking-wide text-muted">{LEVEL[lv]}</h3>
                  {rack.slots
                    .filter((s) => s.lv === lv)
                    .map((s) =>
                      s.item ? (
                        <div
                          key={s.loc}
                          onClick={() => {
                            setSlot(s);
                            wh.current?.select(rackIndex, s, false);
                          }}
                          data-on={s === slot ? "" : undefined}
                          className={cn("grid cursor-pointer gap-1 rounded-lg border px-2.5 py-2 text-sm", s === slot ? "border-brand bg-brand-soft" : "border-transparent hover:bg-surface")}
                        >
                          <div className="flex items-start gap-2">
                            <Link href={s.item.href} className="min-w-0 flex-1 font-semibold hover:text-brand hover:underline" onClick={(e) => e.stopPropagation()}>
                              {s.item.name}
                            </Link>
                            <span className="shrink-0 text-xs tabular-nums">{s.item.qtyText}</span>
                          </div>
                          {s.item.kind === "mat" && (
                            <span className="h-1.5 overflow-hidden rounded-full bg-surface-2">
                              <span className={cn("block h-full rounded-full", dotClass(s.item.state))} style={{ width: `${Math.max(s.item.fill * 100, s.item.state === "out" ? 0 : 4)}%` }} />
                            </span>
                          )}
                          <span className="flex flex-wrap gap-x-2 text-[11.5px] text-muted">
                            <span className="font-mono">{s.loc}</span>
                            <span className="font-mono">{s.item.code}</span>
                            {s.item.stateText && <span className={cn(s.item.state === "out" || s.item.state === "bad" ? "text-danger" : s.item.state === "low" || s.item.state === "repair" ? "text-warning" : "")}>{s.item.stateText}</span>}
                            {s.item.kind === "mat" && <span>เบิก {s.item.picks} ครั้ง/30 วัน</span>}
                          </span>
                        </div>
                      ) : (
                        <div key={s.loc} className="px-2.5 py-1.5 text-xs text-muted">
                          ช่องว่าง <span className="font-mono">{s.loc}</span>
                        </div>
                      ),
                    )}
                </section>
              ))}
            </div>
            <p className="border-t border-line px-4 py-2.5 text-[11.5px] text-muted">ตำแหน่งในชั้นจัดเรียงอัตโนมัติตามจุดจัดเก็บและหมวด · กดชื่อเพื่อเปิดหน้ารายการ</p>
          </aside>
        )}
      </div>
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
