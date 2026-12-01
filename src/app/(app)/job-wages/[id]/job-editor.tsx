"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useMemo, useState } from "react";
import { Button, buttonClass } from "@/components/ui/button";
import { Icon } from "@/components/ui/icon";
import { PageHeader, Section } from "@/components/ui/page-header";
import { useToast } from "@/components/ui/toast";
import { cn } from "@/components/ui/cn";
import { ApiError, apiFetch } from "@/lib/client-api";
import {
  JOB_KINDS, JOB_KIND_LABEL, MAX_JOB_DAYS, calendarHoliday, cellValue, isJobHoliday, jobDays, jobHolidayName, jobTotals, multiplierOf, normalizeJob, setCell,
  plainName as plain, type JobCalendar, type JobKind, type JobSheet,
} from "@/lib/job-wage";
import { JobActions } from "../job-actions";

type Emp = { name: string; nickname: string; position: string; dailyRate: number };
const money = (v: number) => (v ? v.toLocaleString("th-TH", { minimumFractionDigits: 2, maximumFractionDigits: 2 }) : "-");
const units = (v: number) => (v ? String(v) : "-");
const dayLabel = (d: string) => new Date(`${d}T00:00:00`).toLocaleDateString("th-TH", { day: "numeric", month: "short" });
const weekday = (d: string) => new Date(`${d}T00:00:00`).toLocaleDateString("th-TH", { weekday: "short" });
const n = (s: string) => { const x = Number(s); return Number.isFinite(x) && x > 0 ? x : 0; };
let seq = Date.now();

/**
 * One repair job: name and dates, multipliers, the labour grid (two boxes a day per person: work / OT; holiday
 * columns in red; click a date to mark it a holiday or a workday), expenses, and the totals. Saves the whole sheet.
 */
export function JobEditor({ initial, holidays, weeklyOff, employees, writer }: { initial: JobSheet & { id: string }; holidays: [string, string][]; weeklyOff: number[]; employees: Emp[]; writer: boolean }) {
  const toast = useToast();
  const router = useRouter();
  const cal: JobCalendar = useMemo(() => ({ holidays: new Map(holidays), weeklyOff }), [holidays, weeklyOff]);
  const [j, setJ] = useState<JobSheet>(initial);
  const [saved, setSaved] = useState(JSON.stringify(initial));
  const [busy, setBusy] = useState(false);
  const dirty = JSON.stringify({ ...j, id: initial.id }) !== saved;
  const days = jobDays(j);
  const t = jobTotals(j, cal);
  const hasHoliday = days.some((d) => isJobHoliday(j, cal, d)) || t.units.h > 0 || t.units.ho > 0;
  const kinds: JobKind[] = hasHoliday ? [...JOB_KINDS] : ["n", "o"];
  const ro = !writer;
  const nick = (name: string) => employees.find((x) => plain(x.name) === plain(name))?.nickname ?? "";

  // Someone else saved this sheet (live sync re-read the page): show their version unless we have our own edits.
  useEffect(() => {
    const fresh = JSON.stringify(initial);
    if (!dirty && fresh !== saved) { setJ(initial); setSaved(fresh); }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [initial]);

  useEffect(() => {
    if (!dirty) return;
    const warn = (e: BeforeUnloadEvent) => { e.preventDefault(); };
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [dirty]);

  const patch = (p: Partial<JobSheet>) => setJ((x) => ({ ...x, ...p }));
  const patchRow = (i: number, p: Partial<JobSheet["rows"][number]>) => setJ((x) => ({ ...x, rows: x.rows.map((r, k) => (k === i ? { ...r, ...p } : r)) }));

  const save = async () => {
    setBusy(true);
    try {
      const body = {
        ...j,
        multipliers: Object.fromEntries(JOB_KINDS.map((k) => [k, multiplierOf(j, k)])),
        rows: j.rows.map((r) => ({ ...r, rate: Number(r.rate) || 0 })),
        expenses: j.expenses.map((x) => ({ ...x, a: Number(x.a) || 0 })),
      };
      await apiFetch(`/api/job-wages/${initial.id}`, { method: "PUT", body });
      const next = normalizeJob(body as JobSheet, cal);
      setJ(next);
      setSaved(JSON.stringify({ ...next, id: initial.id }));
      toast({ title: "บันทึกแล้ว", message: `รวมสุทธิ ${money(jobTotals(next, cal).net)} บาท`, tone: "success" });
      router.refresh();
    } catch (e) {
      toast({ title: "บันทึกไม่สำเร็จ", message: e instanceof ApiError ? e.message : undefined, tone: "error" });
    } finally {
      setBusy(false);
    }
  };

  const setDate = (k: "fromDate" | "toDate", v: string) => {
    if (!v) return;
    const x = { ...j, [k]: v };
    if (x.toDate < x.fromDate) { if (k === "fromDate") x.toDate = v; else x.fromDate = v; }
    if (jobDays({ fromDate: x.fromDate, toDate: "9999-12-31" }).length && (Date.parse(x.toDate) - Date.parse(x.fromDate)) / 864e5 + 1 > MAX_JOB_DAYS) {
      toast({ title: `ตารางหนึ่งงานได้สูงสุด ${MAX_JOB_DAYS} วัน`, tone: "error" });
      return;
    }
    setJ(normalizeJob(x, cal));
  };

  const toggleDay = (d: string) => {
    const now = isJobHoliday(j, cal, d);
    const fromCal = !!calendarHoliday(cal, d);
    const o = { ...j.dayOverrides };
    if (!now === fromCal) delete o[d]; else o[d] = !now;
    setJ(normalizeJob({ ...j, dayOverrides: o }, cal));
  };

  const pickName = (i: number, v: string) => {
    const r = j.rows[i];
    const e = employees.find((x) => plain(x.name) === plain(v));
    patchRow(i, { name: v, ...(e && !r.pos ? { pos: e.position } : {}), ...(e && !Number(r.rate) && e.dailyRate ? { rate: e.dailyRate } : {}) });
  };

  const boxCls = (h: boolean) => cn("h-7 w-11 rounded border bg-panel px-0.5 text-center text-[12.5px] tabular-nums focus:outline-2 focus:outline-brand disabled:bg-transparent", h ? "border-danger/50 font-semibold text-danger" : "border-line");
  const thHol = "bg-danger/10 text-danger";
  const red = (k: string) => (k.startsWith("h") ? "text-danger" : "");

  return (
    <div data-unsaved={dirty ? "true" : undefined}>
      <PageHeader
        title={j.name || "(ไม่มีชื่อ)"}
        description={`${days.length ? `${dayLabel(days[0])}${days.length > 1 ? ` – ${dayLabel(days[days.length - 1])}` : ""} · ` : ""}${t.people} คน · รวมสุทธิ ${money(t.net)} บาท`}
        actions={
          <>
            <Link href="/job-wages" className={buttonClass("ghost")}><Icon name="back" size={15} /> รายการตารางงาน</Link>
            <JobActions id={initial.id} name={j.name} writer={writer} afterDelete="/job-wages" />
            {writer && <Button onClick={save} loading={busy} disabled={!dirty}><Icon name="check" size={15} /> {dirty ? "บันทึก" : "บันทึกแล้ว"}</Button>}
          </>
        }
      />

      {/* F-pattern: the figures people look for first sit on top. */}
      <div className="mb-4 grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Stat label="ค่าแรง" value={money(t.labour)} />
        <Stat label="ค่าใช้จ่ายของงาน" value={money(t.expenses)} />
        <Stat label="รวมสุทธิ" value={money(t.net)} strong />
        <Stat label="แรงรวม (ปกติ / OT)" value={`${units(t.units.n + t.units.h)} / ${units(t.units.o + t.units.ho)}`} />
      </div>

      <Section title="ข้อมูลงาน">
        <div className="grid gap-3 md:grid-cols-4">
          <label className="text-sm md:col-span-2"><span className="mb-1 block font-semibold">ชื่องาน</span>
            <input className="input" value={j.name} disabled={ro} maxLength={200} onChange={(e) => patch({ name: e.target.value })} /></label>
          <label className="text-sm"><span className="mb-1 block font-semibold">วันที่เริ่ม</span>
            <input type="date" className="input" value={j.fromDate} disabled={ro} onChange={(e) => setDate("fromDate", e.target.value)} /></label>
          <label className="text-sm"><span className="mb-1 block font-semibold">วันที่สิ้นสุด</span>
            <input type="date" className="input" value={j.toDate} disabled={ro} onChange={(e) => setDate("toDate", e.target.value)} /></label>
        </div>
        <div className="mt-3 text-sm">
          <span className="mb-1 block font-semibold">ตัวคูณค่าแรง</span>
          <p className="mb-2 text-[12.5px] text-muted">เงิน = แรง × ค่าแรงต่อวัน × ตัวคูณ — ถ้ากรอกแรงที่คูณมาแล้ว (เช่น OT 1.5 แรง) ให้คงตัวคูณ = 1</p>
          <div className="flex flex-wrap gap-4">
            {JOB_KINDS.map((k) => (
              <label key={k} className={cn("inline-flex items-center gap-1.5", red(k))}>{JOB_KIND_LABEL[k]} ×
                <input className={boxCls(false)} inputMode="decimal" disabled={ro} value={j.multipliers[k] ?? 1} aria-label={`ตัวคูณ ${JOB_KIND_LABEL[k]}`}
                  onChange={(e) => patch({ multipliers: { ...j.multipliers, [k]: e.target.value } })} />
              </label>
            ))}
          </div>
        </div>
      </Section>

      <Section title="ตารางแรงงาน" aside={<span className="text-[12px] text-muted"><b className="text-danger">สีแดง = วันหยุด</b> (จากปฏิทิน) · {writer ? "กดที่วันที่เพื่อสลับวันหยุด/วันทำงาน · " : ""}กรอกเป็นจำนวนแรง เช่น 1, 1.5, 2</span>}>
        <div className="overflow-x-auto rounded border border-line">
          <table className="border-collapse text-[12.5px]">
            <thead className="bg-surface text-[12px]">
              <tr>
                <th rowSpan={2} className="sticky left-0 z-10 border border-line bg-surface px-1.5">#</th>
                <th rowSpan={2} className="sticky left-7 z-10 min-w-[190px] border border-line bg-surface px-2 text-left">รายชื่อ</th>
                <th rowSpan={2} className="border border-line px-2 text-left">ชื่อเล่น</th>
                <th rowSpan={2} className="min-w-[110px] border border-line px-2 text-left">ตำแหน่ง</th>
                <th rowSpan={2} className="border border-line px-1.5">ค่าแรง/วัน</th>
                {days.map((d) => {
                  const h = jobHolidayName(j, cal, d);
                  return (
                    <th key={d} colSpan={2} className={cn("border border-line px-1 py-0.5 font-semibold", h && thHol)}>
                      <button type="button" disabled={ro} onClick={() => toggleDay(d)} className="rounded px-1 hover:bg-fg/5 disabled:hover:bg-transparent" title={writer ? (h ? "เปลี่ยนเป็นวันทำงาน" : "กำหนดเป็นวันหยุด") : undefined}>
                        {weekday(d)} {dayLabel(d)}
                      </button>
                      <div className="text-[10.5px] font-normal">{h || "วันทำงาน"}</div>
                    </th>
                  );
                })}
                <th colSpan={kinds.length} className="border border-line px-1.5">รวมแรง</th>
                <th colSpan={kinds.length} className="border border-line px-1.5">รวมค่าแรง (บาท)</th>
                <th rowSpan={2} className="border border-line px-1.5">วันทำงาน<br />ปกติ</th>
                <th rowSpan={2} className="border border-line px-1.5">วันทำงาน<br />จริง</th>
                <th rowSpan={2} className="border border-line px-1.5">จำนวน<br />แรง</th>
                <th rowSpan={2} className="border border-line bg-brand/10 px-2">รวมค่าจ้าง</th>
                {writer && <th rowSpan={2} className="border border-line" />}
              </tr>
              <tr>
                {days.map((d) => {
                  const h = isJobHoliday(j, cal, d);
                  return [
                    <th key={`${d}w`} className={cn("border border-line px-1 font-normal", h && thHol)}>ทำงาน</th>,
                    <th key={`${d}t`} className={cn("border border-line px-1 font-normal text-danger", h && thHol)}>โอที</th>,
                  ];
                })}
                {[0, 1].map((g) => kinds.map((k) => <th key={`${g}${k}`} className={cn("border border-line px-1 font-normal", red(k))}>{JOB_KIND_LABEL[k]}</th>))}
              </tr>
            </thead>
            <tbody>
              {j.rows.map((r, i) => {
                const o = t.rows[i];
                return (
                  <tr key={r.id} className="hover:bg-surface/60">
                    <td className="sticky left-0 border border-line bg-panel px-1.5 text-center text-muted">{i + 1}</td>
                    <td className="sticky left-7 border border-line bg-panel px-1">
                      <input className="input h-7 w-full text-[12.5px]" list="job-emps" value={r.name} disabled={ro} aria-label="รายชื่อ" onChange={(e) => pickName(i, e.target.value)} />
                    </td>
                    <td className="whitespace-nowrap border border-line px-2 text-muted">{nick(r.name) || "-"}</td>
                    <td className="border border-line px-1"><input className="input h-7 w-full text-[12.5px]" value={r.pos} disabled={ro} aria-label="ตำแหน่ง" onChange={(e) => patchRow(i, { pos: e.target.value })} /></td>
                    <td className="border border-line px-1"><input className={cn(boxCls(false), "w-16 text-right")} inputMode="decimal" value={r.rate || ""} disabled={ro} aria-label="ค่าแรงต่อวัน" onChange={(e) => patchRow(i, { rate: e.target.value })} /></td>
                    {days.map((d) => {
                      const h = isJobHoliday(j, cal, d);
                      return (["w", "t"] as const).map((b) => (
                        <td key={d + b} className={cn("border border-line px-0.5 text-center", h && "bg-danger/5")}>
                          <input className={boxCls(h)} inputMode="decimal" disabled={ro} defaultValue={cellValue(r, d, b) || ""} key={`${d}${b}${cellValue(r, d, b)}`}
                            aria-label={`${b === "w" ? "ทำงาน" : "โอที"} ${dayLabel(d)} ${r.name}`}
                            onBlur={(e) => { const v = n(e.target.value); if (v !== cellValue(r, d, b)) patchRow(i, { c: setCell(r, d, b, v, h).c }); }}
                            onKeyDown={(e) => { if (e.key === "Enter") (e.target as HTMLInputElement).blur(); }} />
                        </td>
                      ));
                    })}
                    {kinds.map((k) => <td key={`u${k}`} className={cn("border border-line px-1.5 text-right tabular-nums", red(k))}>{units(o.units[k])}</td>)}
                    {kinds.map((k) => <td key={`a${k}`} className={cn("border border-line px-1.5 text-right tabular-nums", red(k))}>{money(o.amounts[k])}</td>)}
                    <td className="border border-line px-1.5 text-center tabular-nums">{t.workdays}</td>
                    <td className="border border-line px-1.5 text-center tabular-nums">{o.daysWorked}</td>
                    <td className="border border-line px-1.5 text-right font-semibold tabular-nums">{units(o.allUnits)}</td>
                    <td className="border border-line bg-brand/5 px-2 text-right font-semibold tabular-nums">{money(o.total)}</td>
                    {writer && (
                      <td className="border border-line px-0.5 text-center">
                        <button className="rounded p-1 text-muted hover:bg-danger/10 hover:text-danger" aria-label={`ลบแถว ${r.name}`}
                          onClick={() => { if (window.confirm(`ลบ ${r.name || "(ไม่มีชื่อ)"} ออกจากตารางนี้?`)) patch({ rows: j.rows.filter((_, k) => k !== i) }); }}>
                          <Icon name="trash" size={14} />
                        </button>
                      </td>
                    )}
                  </tr>
                );
              })}
            </tbody>
            <tfoot className="bg-surface font-semibold">
              <tr>
                <td colSpan={5 + days.length * 2} className="sticky left-0 border border-line px-2 text-right">รวม</td>
                {kinds.map((k) => <td key={`u${k}`} className={cn("border border-line px-1.5 text-right tabular-nums", red(k))}>{units(t.units[k])}</td>)}
                {kinds.map((k) => <td key={`a${k}`} className={cn("border border-line px-1.5 text-right tabular-nums", red(k))}>{money(t.amounts[k])}</td>)}
                <td className="border border-line" />
                <td className="border border-line px-1.5 text-center tabular-nums">{t.daysWorked}</td>
                <td className="border border-line px-1.5 text-right tabular-nums">{units(t.allUnits)}</td>
                <td className="border border-line bg-brand/10 px-2 text-right tabular-nums">{money(t.labour)}</td>
                {writer && <td className="border border-line" />}
              </tr>
            </tfoot>
          </table>
        </div>
        <datalist id="job-emps">{employees.map((e) => <option key={e.name} value={e.name} />)}</datalist>
        {writer && (
          <Button variant="secondary" size="sm" className="mt-2" onClick={() => patch({ rows: [...j.rows, { id: ++seq, name: "", pos: "", rate: "", c: {} }] })}>
            <Icon name="plus" size={14} /> เพิ่มคน
          </Button>
        )}
      </Section>

      <Section title="ค่าใช้จ่ายของงาน">
        <div className="max-w-xl">
          <table className="w-full border-collapse text-sm">
            <tbody>
              {j.expenses.map((x, i) => (
                <tr key={x.id}>
                  <td className="w-8 py-1 text-center text-muted">{i + 1}</td>
                  <td className="py-1 pr-2"><input className="input h-8 w-full" value={x.n} disabled={ro} placeholder="รายการ" aria-label="รายการค่าใช้จ่าย"
                    onChange={(e) => patch({ expenses: j.expenses.map((y, k) => (k === i ? { ...y, n: e.target.value } : y)) })} /></td>
                  <td className="w-36 py-1"><input className="input h-8 w-full text-right tabular-nums" inputMode="decimal" value={x.a || ""} disabled={ro} placeholder="0.00" aria-label="จำนวนเงิน"
                    onChange={(e) => patch({ expenses: j.expenses.map((y, k) => (k === i ? { ...y, a: e.target.value } : y)) })} /></td>
                  {writer && <td className="w-8 text-center"><button className="rounded p-1 text-muted hover:bg-danger/10 hover:text-danger" aria-label={`ลบ ${x.n}`} onClick={() => patch({ expenses: j.expenses.filter((_, k) => k !== i) })}><Icon name="trash" size={14} /></button></td>}
                </tr>
              ))}
            </tbody>
            <tfoot className="border-t border-line">
              <tr><td /><td className="py-1.5 text-right">รวมค่าใช้จ่ายของงาน</td><td className="py-1.5 text-right tabular-nums">{money(t.expenses)}</td></tr>
              <tr><td /><td className="py-1.5 text-right">ค่าแรง (จากตารางแรงงาน)</td><td className="py-1.5 text-right tabular-nums">{money(t.labour)}</td></tr>
              <tr className="text-base font-bold"><td /><td className="py-1.5 text-right">รวมสุทธิ</td><td className="py-1.5 text-right tabular-nums">{money(t.net)}</td></tr>
            </tfoot>
          </table>
          {writer && (
            <Button variant="secondary" size="sm" className="mt-2" onClick={() => patch({ expenses: [...j.expenses, { id: ++seq, n: "", a: "" }] })}>
              <Icon name="plus" size={14} /> เพิ่มรายการค่าใช้จ่าย
            </Button>
          )}
        </div>
      </Section>
      {dirty && writer && (
        <div className="sticky bottom-3 z-20 mt-4 flex items-center justify-between gap-3 rounded-lg border border-warning/40 bg-panel px-4 py-2.5 shadow-lg">
          <span className="text-sm"><Icon name="alert" size={15} className="mr-1 inline text-warning" />มีการแก้ไขที่ยังไม่บันทึก</span>
          <Button onClick={save} loading={busy}><Icon name="check" size={15} /> บันทึก</Button>
        </div>
      )}
    </div>
  );
}

function Stat({ label, value, strong }: { label: string; value: string; strong?: boolean }) {
  return (
    <div className={cn("rounded-lg border px-3.5 py-2.5", strong ? "border-brand/40 bg-brand/5" : "border-line bg-panel")}>
      <div className="text-[12px] text-muted">{label}</div>
      <div className={cn("tabular-nums", strong ? "text-xl font-bold text-brand" : "text-lg font-semibold")}>{value}</div>
    </div>
  );
}
