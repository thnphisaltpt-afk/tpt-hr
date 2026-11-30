"use client";

import { useRouter } from "next/navigation";
import { toBase } from "@/lib/pack";
import { BackdateField, backdateIso } from "@/components/ui/backdate-field";
import { useMemo, useState } from "react";
import { Button, ButtonLink } from "@/components/ui/button";
import { FormField } from "@/components/ui/form-field";
import { Icon } from "@/components/ui/icon";
import { useToast } from "@/components/ui/toast";
import { Badge } from "@/components/ui/badge";
import { cn } from "@/components/ui/cn";
import { Thumb } from "@/components/ui/thumb";
import { ApiError, apiFetch, useMutation } from "@/lib/client-api";
import type { MaterialOption } from "@/lib/options";
import { TemplateBar } from "./template-bar";

const fmt = (v: string) => Number(v).toLocaleString();

interface Line {
  key: number;
  materialId: string;
  qty: string;
  /** Unit the quantity is typed in (v1.37): the material's own unit (empty) or one of its pack units. */
  unit?: string;
}

export interface EquipmentChoice {
  id: string;
  code: string;
  name: string;
  category: string;
}

/**
 * Create or edit a requisition — one document for the job's materials (issued from stock) and equipment (borrowed,
 * returned later). Quantities and equipment availability are checked here and again on the server.
 */
export function RequisitionForm({
  materials,
  equipment,
  canBorrow,
  minDue,
  jobs,
  defaultJobId,
  initial,
  copyFrom,
}: {
  materials: MaterialOption[];
  /** Equipment that can be borrowed now (plus what this document already holds when editing). */
  equipment: EquipmentChoice[];
  canBorrow: boolean;
  minDue: string;
  /** Open jobs (งาน) to file this requisition under; a job keeps several requisitions together for its cost summary. */
  jobs: { id: string; docNo: string; name: string }[];
  defaultJobId?: string;
  initial?: {
    id: string;
    status: string;
    purpose: string;
    note: string;
    jobId: string;
    items: { materialId: string; qty: string }[];
    equipmentIds: string[];
    dueAt: string;
    requestedAt?: string;
  };
  /** "ทำซ้ำใบนี้": a new requisition pre-filled from an earlier one (its purpose, job, note and materials). */
  copyFrom?: {
    docNo: string;
    purpose: string;
    note: string;
    jobId: string;
    items: { materialId: string; qty: string }[];
  };
}) {
  const editing = !!initial;
  const seed = initial ?? copyFrom;
  const router = useRouter();
  const toast = useToast();
  const [lines, setLines] = useState<Line[]>(
    seed?.items.length ? seed.items.map((i, k) => ({ key: k, ...i })) : [],
  );
  const [selected, setSelected] = useState<string[]>(
    initial?.equipmentIds ?? [],
  );
  const [requestedAt, setRequestedAt] = useState(initial?.requestedAt ?? "");
  const [filter, setFilter] = useState("");
  const [catQ, setCatQ] = useState("");
  const [catCat, setCatCat] = useState("");
  const [lowOnly, setLowOnly] = useState(false);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [problems, setProblems] = useState<string[]>([]);
  const byId = new Map(materials.map((m) => [m.value, m]));
  const categories = useMemo(
    () => [...new Set(materials.map((m) => m.category))].sort(),
    [materials],
  );
  const catalog = useMemo(() => {
    const words = catQ.trim().toLowerCase().split(/\s+/).filter(Boolean);
    return materials.filter(
      (m) =>
        (!catCat || m.category === catCat) &&
        (!lowOnly || Number(m.onHand) <= Number(m.min)) &&
        words.every((w) => m.label.toLowerCase().includes(w)),
    );
  }, [materials, catQ, catCat, lowOnly]);
  const shown = useMemo(() => {
    const f = filter.trim().toLowerCase();
    return f
      ? equipment.filter((e) =>
          `${e.code} ${e.name} ${e.category}`.toLowerCase().includes(f),
        )
      : equipment;
  }, [equipment, filter]);
  const save = useMutation((key: string, body: Record<string, unknown>) =>
    apiFetch<{ id: string; docNo?: string }>(
      editing ? `/api/requisitions/${initial!.id}` : "/api/requisitions",
      { method: editing ? "PUT" : "POST", body, idempotencyKey: key },
    ),
  );

  const offered = useMemo(
    () => new Set(materials.map((m) => m.value)),
    [materials],
  );
  const update = (key: number, patch: Partial<Line>) =>
    setLines((ls) => ls.map((l) => (l.key === key ? { ...l, ...patch } : l)));
  const addLine = (materialId: string) =>
    setLines((ls) =>
      ls.some((l) => l.materialId === materialId)
        ? ls
        : [
            ...ls,
            {
              key: Math.max(-1, ...ls.map((x) => x.key)) + 1,
              materialId,
              qty: "1",
            },
          ],
    );
  const toggle = (id: string) =>
    setSelected((s) =>
      s.includes(id) ? s.filter((x) => x !== id) : [...s, id],
    );

  async function submit(form: HTMLFormElement, forApproval: boolean) {
    const f = Object.fromEntries(new FormData(form)) as Record<string, string>;
    const errs: Record<string, string> = {};
    if (!f.purpose?.trim()) errs.purpose = "กรุณาระบุวัตถุประสงค์";
    const used = lines.filter((l) => l.materialId);
    if (used.length === 0 && selected.length === 0)
      errs.items = "กรุณาเลือกวัสดุหรืออุปกรณ์อย่างน้อย 1 รายการ";
    if (new Set(used.map((l) => l.materialId)).size !== used.length)
      errs.items = "มีวัสดุซ้ำกัน กรุณารวมเป็นรายการเดียว";
    for (const l of used) {
      const m = byId.get(l.materialId)!;
      if (!(Number(l.qty) > 0)) errs[`qty-${l.key}`] = "ระบุจำนวน";
      else if (baseQty(l) > Number(m.onHand))
        errs[`qty-${l.key}`] =
          `เกินคงเหลือ (${Number(m.onHand).toLocaleString()})`;
    }
    if (selected.length > 0) {
      if (!f.dueAt) errs.dueAt = "กรุณาระบุกำหนดคืนอุปกรณ์";
      else if (
        requestedAt
          ? new Date(f.dueAt) <= new Date(requestedAt)
          : new Date(f.dueAt) <= new Date()
      )
        errs.dueAt = requestedAt
          ? "กำหนดคืนต้องอยู่หลังวันที่ขอเบิก"
          : "กำหนดคืนต้องเป็นเวลาในอนาคต";
    }
    setErrors(errs);
    setProblems([]);
    if (Object.keys(errs).length) return;
    try {
      const r = await save.run({
        purpose: f.purpose,
        note: f.note,
        jobId: f.jobId || null,
        submit: forApproval,
        items: used.map((l) => ({
          materialId: l.materialId,
          requestedQty: baseQty(l),
        })),
        equipmentIds: selected,
        // datetime-local has no zone; the browser's local time is the user's (company) time.
        dueAt: selected.length ? new Date(f.dueAt).toISOString() : null,
        requestedAt: backdateIso(requestedAt),
      });
      if (!r) return;
      toast({
        tone: "success",
        title: forApproval ? "ส่งขออนุมัติเรียบร้อย" : "บันทึกเรียบร้อย",
        message: r.docNo,
      });
      router.replace(`/requisitions/${r.id}`); // the submitted form leaves history, so "back" goes to the list
      router.refresh();
    } catch (err) {
      if (!(err instanceof ApiError)) throw err;
      setErrors(err.fieldErrors);
      if (Array.isArray(err.details) && typeof err.details[0] === "string")
        setProblems(err.details as string[]);
      toast({ tone: "error", title: "บันทึกไม่สำเร็จ", message: err.message });
    }
  }

  /** The quantity in the material's own unit (stock is always counted in it). */
  function baseQty(l: Line) {
    const m = byId.get(l.materialId);
    if (!m) return Number(l.qty);
    return toBase(Number(l.qty) || 0, l.unit || m.unit, m.unit, m.packs) ?? Number(l.qty);
  }
  const noEnter = (e: React.KeyboardEvent) => {
    if (e.key === "Enter") e.preventDefault(); // Enter in a search box filters; it must not submit the requisition
  };
  const stopped = lines.some((l) => {
    const m = byId.get(l.materialId);
    return m && baseQty(l) > Number(m.onHand);
  });

  return (
    <form
      noValidate
      onSubmit={(e) => {
        e.preventDefault();
        submit(e.currentTarget, true);
      }}
      className="grid items-start gap-4 xl:grid-cols-[minmax(0,1fr)_25rem]"
    >
      {/* Left: what can be picked. */}
      <div className="min-w-0 space-y-4">
        <section className="card spot p-4" aria-labelledby="catalog-title">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2
              id="catalog-title"
              className="flex items-center gap-2 text-[15px] font-semibold"
            >
              <Icon name="materials" size={17} className="text-brand" />{" "}
              ค้นหาและเลือกวัสดุสิ้นเปลือง
            </h2>
            <span className="rounded-full border border-line bg-surface px-2 py-0.5 font-mono text-[11px] text-muted">
              {catalog.length} / {materials.length} รายการ
            </span>
          </div>
          <div className="mt-3 grid gap-2 sm:grid-cols-[minmax(0,1fr)_13rem]">
            <label className="relative block">
              <Icon
                name="search"
                size={15}
                className="pointer-events-none absolute left-2.5 top-1/2 -translate-y-1/2 text-muted"
              />
              <input
                className="input pl-8"
                value={catQ}
                onChange={(e) => setCatQ(e.target.value)}
                onKeyDown={noEnter}
                placeholder="ค้นหาชื่อวัสดุ หรือรหัส"
                aria-label="ค้นหาวัสดุ"
              />
            </label>
            <select
              className="input"
              value={catCat}
              onChange={(e) => setCatCat(e.target.value)}
              aria-label="ประเภทวัสดุ"
            >
              <option value="">ทุกประเภท</option>
              {categories.map((c) => (
                <option key={c}>{c}</option>
              ))}
            </select>
          </div>
          <label className="mt-2 inline-flex cursor-pointer items-center gap-2 text-xs font-medium text-muted">
            <input
              type="checkbox"
              checked={lowOnly}
              onChange={(e) => setLowOnly(e.target.checked)}
              className="h-3.5 w-3.5"
            />{" "}
            แสดงเฉพาะวัสดุใกล้หมด
          </label>

          {catalog.length === 0 ? (
            <p className="mt-3 rounded-lg border border-dashed border-line-strong px-3 py-8 text-center text-sm text-muted">
              {materials.length ? "ไม่พบวัสดุที่ค้นหา" : "ยังไม่มีวัสดุในระบบ"}
            </p>
          ) : (
            <ul
              className="scroll-thin mt-3 grid max-h-[34rem] gap-3 overflow-y-auto pr-1 md:grid-cols-2"
              aria-label="รายการวัสดุ"
            >
              {catalog.map((m) => {
                const onHand = Number(m.onHand);
                const out = onHand <= 0;
                const low = !out && onHand <= Number(m.min);
                const added = lines.some((l) => l.materialId === m.value);
                return (
                  <li
                    key={m.value}
                    className={cn(
                      "flex flex-col overflow-hidden rounded-lg border bg-panel transition-colors",
                      added
                        ? "border-brand/60 bg-brand-soft/50"
                        : "border-line hover:border-line-strong",
                      out && "opacity-60",
                    )}
                  >
                    <div className="flex gap-3 p-3">
                      <Thumb
                        attachmentId={m.photoId}
                        alt={m.label}
                        size={72}
                        icon="materials"
                        className={cn("rounded-lg", out && "grayscale")}
                      />
                      <div className="min-w-0 flex-1">
                        <div className="flex items-start justify-between gap-2">
                          <span className="truncate font-mono text-[11.5px] font-semibold text-info">
                            {m.label.split(" · ")[0]}
                          </span>
                          <Badge
                            tone={out ? "danger" : low ? "warning" : "success"}
                            className="!px-1.5 !py-0.5 text-[10.5px]"
                          >
                            {out ? "หมด" : low ? "ใกล้หมด" : "ปกติ"}
                          </Badge>
                        </div>
                        <p className="mt-0.5 line-clamp-2 text-[13.5px] font-semibold leading-snug text-fg">
                          {m.label.split(" · ").slice(1).join(" · ")}
                        </p>
                        <p className="mt-1 text-xs text-muted">
                          คงเหลือ{" "}
                          <strong
                            className={cn(
                              "font-mono",
                              out || low ? "text-danger" : "text-success",
                            )}
                          >
                            {fmt(m.onHand)}
                          </strong>{" "}
                          {m.unit} · ขั้นต่ำ{" "}
                          <span className="font-mono">{fmt(m.min)}</span>
                        </p>
                      </div>
                    </div>
                    <div className="mt-auto flex items-center justify-between gap-2 border-t border-line bg-surface/60 px-3 py-1.5">
                      <span className="min-w-0 truncate text-[11.5px] text-muted">
                        {m.location ? `ที่เก็บ: ${m.location}` : m.category}
                      </span>
                      <button
                        type="button"
                        disabled={out}
                        onClick={() => addLine(m.value)}
                        aria-pressed={added}
                        aria-label={`${added ? "อยู่ในใบเบิกแล้ว" : "เพิ่มลงใบเบิก"} ${m.label}`}
                        className={cn(
                          "inline-flex h-7 shrink-0 items-center gap-1 rounded px-2 text-xs font-semibold transition-colors disabled:cursor-not-allowed",
                          added
                            ? "text-success"
                            : "text-brand-ink hover:bg-brand-soft",
                        )}
                      >
                        <Icon name={added ? "check" : "plus"} size={14} />{" "}
                        {added ? "อยู่ในใบเบิกแล้ว" : "เพิ่มลงใบเบิก"}
                      </button>
                    </div>
                  </li>
                );
              })}
            </ul>
          )}
        </section>

        {canBorrow && (
          <section className="card spot p-4" aria-labelledby="borrow-title">
            <h2
              id="borrow-title"
              className="flex flex-wrap items-center gap-2 text-[15px] font-semibold"
            >
              <Icon name="loan" size={17} className="text-brand" /> อุปกรณ์ที่ยืม{" "}
              <span className="text-xs font-normal text-muted">
                ต้องคืน · เลือกแล้ว {selected.length} รายการ
              </span>
            </h2>
            <input
              className="input mb-2 mt-3"
              placeholder="ค้นหารหัส ชื่อ หรือประเภทอุปกรณ์…"
              value={filter}
              onChange={(e) => setFilter(e.target.value)}
              onKeyDown={noEnter}
              aria-label="ค้นหาอุปกรณ์"
            />
            {equipment.length === 0 ? (
              <p className="rounded border border-dashed border-line-strong px-3 py-4 text-center text-sm text-muted">
                ไม่มีอุปกรณ์ที่พร้อมให้ยืมในขณะนี้
              </p>
            ) : (
              <ul className="scroll-thin max-h-60 divide-y divide-line/70 overflow-y-auto rounded border border-line">
                {shown.map((e) => (
                  <li key={e.id}>
                    <label className="flex cursor-pointer items-center gap-3 px-3 py-2 transition-colors hover:bg-surface-2">
                      <input
                        type="checkbox"
                        checked={selected.includes(e.id)}
                        onChange={() => toggle(e.id)}
                        aria-label={`${e.code} ${e.name}`}
                        className="h-4 w-4"
                      />
                      <span className="font-mono text-[13px] text-brand-ink">
                        {e.code}
                      </span>
                      <span className="min-w-0 flex-1 truncate text-sm">
                        {e.name}
                      </span>
                      <span className="hidden text-xs text-muted sm:inline">
                        {e.category}
                      </span>
                    </label>
                  </li>
                ))}
                {shown.length === 0 && (
                  <li className="px-3 py-4 text-center text-sm text-muted">
                    ไม่พบอุปกรณ์ที่ค้นหา
                  </li>
                )}
              </ul>
            )}
            <p className="mt-2 text-xs text-muted">
              แสดงเฉพาะอุปกรณ์ที่ “พร้อมใช้งาน” และยังไม่ถูกจองในใบเบิกอื่น · ไม่ยืมให้เว้นว่างไว้
            </p>
          </section>
        )}
      </div>

      {/* Right: the document being filled in. */}
      <aside className="card min-w-0 space-y-4 p-4 xl:sticky xl:top-20">
        <div>
          <p className="eyebrow">{editing ? "แก้ไขใบเบิก" : "ใบเบิกใหม่"}</p>
          <h2 className="mt-0.5 text-lg font-bold text-fg">แบบฟอร์มขอเบิก</h2>
        </div>

        {(errors.items || problems.length > 0) && (
          <div role="alert" className="space-y-2">
            {errors.items && (
              <p className="rounded border border-danger/30 bg-danger/[0.05] px-3 py-2 text-sm text-danger">
                {errors.items}
              </p>
            )}
            {problems.length > 0 && (
              <ul className="list-inside list-disc rounded border border-danger/30 bg-danger/[0.05] p-3 text-sm text-danger">
                {problems.map((p) => (
                  <li key={p}>{p}</li>
                ))}
              </ul>
            )}
          </div>
        )}

        <FormField
          label="วัตถุประสงค์ / งาน"
          htmlFor="purpose"
          required
          error={errors.purpose}
        >
          <input
            id="purpose"
            name="purpose"
            className="input"
            defaultValue={seed?.purpose}
            maxLength={500}
            placeholder="เช่น ซ่อมบำรุงไลน์ผลิต 2"
            aria-invalid={!!errors.purpose}
          />
        </FormField>
        <BackdateField
          id="requestedAt"
          label="วันที่ขอเบิก"
          value={requestedAt}
          onChange={setRequestedAt}
          hint="เว้นว่าง = ตอนนี้ · ลงย้อนหลังได้เมื่อกรอกจากใบเบิกกระดาษ (ห้ามเป็นวันในอนาคต)"
        />
        {errors.requestedAt && (
          <p className="-mt-2 text-xs text-danger">{errors.requestedAt}</p>
        )}
        <FormField
          label="งาน (ถ้าเบิกหลายครั้งในงานเดียวกัน)"
          htmlFor="jobId"
          error={errors.jobId}
        >
          <select
            id="jobId"
            name="jobId"
            className="input"
            defaultValue={seed?.jobId || defaultJobId || ""}
          >
            <option value="">- ไม่ระบุงาน -</option>
            {jobs.map((j) => (
              <option key={j.id} value={j.id}>
                {j.docNo} · {j.name}
              </option>
            ))}
          </select>
        </FormField>

        <div>
          <TemplateBar lines={lines} setLines={setLines} offered={offered} />
          <div className="mb-1.5 flex items-center justify-between gap-2">
            <h3 className="text-[13px] font-semibold text-fg">
              รายการวัสดุในใบเบิก ({lines.length} รายการ)
            </h3>
            {lines.length > 0 && (
              <button
                type="button"
                onClick={() => setLines([])}
                className="text-xs font-medium text-danger hover:underline"
              >
                ล้างทั้งหมด
              </button>
            )}
          </div>
          {lines.length === 0 ? (
            <p className="rounded border border-dashed border-line-strong px-3 py-5 text-center text-xs text-muted">
              กด “เพิ่มลงใบเบิก” ที่วัสดุทางซ้าย · ไม่เบิกวัสดุให้เว้นว่างไว้
            </p>
          ) : (
            <ul className="divide-y divide-line/70 rounded border border-line">
              {lines.map((l, idx) => {
                const m = byId.get(l.materialId);
                return (
                  <li
                    key={l.key}
                    className="flex items-center gap-2 px-2.5 py-2"
                  >
                    <Thumb
                      attachmentId={m?.photoId}
                      alt=""
                      size={32}
                      icon="materials"
                    />
                    <div className="min-w-0 flex-1">
                      <p className="truncate text-[13px] font-medium">
                        {m ? m.label.split(" · ").slice(1).join(" · ") : "-"}
                      </p>
                      <p className="text-[11px] text-muted">
                        คงเหลือ {m ? `${fmt(m.onHand)} ${m.unit}` : "-"}
                        {m && l.unit && l.unit !== m.unit && Number(l.qty) > 0 && (
                          <> · เบิก = {baseQty(l).toLocaleString("th-TH")} {m.unit}</>
                        )}
                      </p>
                      {errors[`qty-${l.key}`] && (
                        <p className="text-[11px] text-danger">
                          {errors[`qty-${l.key}`]}
                        </p>
                      )}
                    </div>
                    <input
                      type="number"
                      min={0}
                      step="any"
                      className="input h-8 w-[4.5rem] px-2 py-0 text-right font-mono"
                      value={l.qty}
                      onChange={(e) => update(l.key, { qty: e.target.value })}
                      onKeyDown={noEnter}
                      aria-label={`จำนวนรายการที่ ${idx + 1}`}
                      aria-invalid={!!errors[`qty-${l.key}`]}
                    />
                    {m && m.packs.length ? (
                      <select
                        className="input h-8 w-[4.75rem] shrink-0 px-1 py-0 text-[11px]"
                        value={l.unit || m.unit}
                        onChange={(e) => update(l.key, { unit: e.target.value })}
                        aria-label={`หน่วยรายการที่ ${idx + 1}`}
                        title={l.unit && l.unit !== m.unit ? `= ${baseQty(l).toLocaleString("th-TH")} ${m.unit}` : undefined}
                      >
                        <option value={m.unit}>{m.unit}</option>
                        {m.packs.map((p) => (
                          <option key={p.name} value={p.name}>
                            {p.name} ({p.factor})
                          </option>
                        ))}
                      </select>
                    ) : (
                      <span className="w-8 shrink-0 truncate text-[11px] text-muted">
                        {m?.unit}
                      </span>
                    )}
                    <button
                      type="button"
                      onClick={() =>
                        setLines((ls) => ls.filter((x) => x.key !== l.key))
                      }
                      aria-label={`ลบรายการที่ ${idx + 1}`}
                      className="flex h-7 w-7 shrink-0 items-center justify-center rounded text-muted hover:bg-danger/10 hover:text-danger"
                    >
                      <Icon name="close" size={14} />
                    </button>
                  </li>
                );
              })}
            </ul>
          )}
        </div>

        {canBorrow && (
          <FormField
            label="กำหนดคืนอุปกรณ์"
            htmlFor="dueAt"
            required={selected.length > 0}
            error={errors.dueAt}
            hint={
              selected.length
                ? `ยืมอุปกรณ์ ${selected.length} รายการ`
                : "ต้องระบุเมื่อเลือกอุปกรณ์"
            }
          >
            <input
              id="dueAt"
              name="dueAt"
              type="datetime-local"
              className="input"
              min={requestedAt || minDue}
              defaultValue={initial?.dueAt}
            />
          </FormField>
        )}
        <FormField label="หมายเหตุ" htmlFor="note">
          <textarea
            id="note"
            name="note"
            rows={2}
            className="input"
            defaultValue={seed?.note}
            maxLength={1000}
          />
        </FormField>

        <p
          className={cn(
            "flex items-start gap-2 rounded border px-3 py-2 text-xs",
            stopped
              ? "border-danger/30 bg-danger/[0.05] text-danger"
              : "border-line bg-surface text-muted",
          )}
        >
          <Icon
            name={stopped ? "alert" : "check"}
            size={14}
            className={cn("mt-px shrink-0", !stopped && "text-success")}
          />
          {stopped
            ? "มีรายการเกินจำนวนคงเหลือ กรุณาลดจำนวน"
            : "ระบบตรวจจำนวนคงเหลือ แต่ยังไม่ตัดสต็อกจนกว่าเจ้าหน้าที่คลังจะจ่ายจริงหลังอนุมัติ"}
        </p>

        <div className="space-y-2 border-t border-line pt-4">
          <Button
            type="submit"
            loading={save.loading}
            className="h-11 w-full text-[15px]"
          >
            {editing && initial!.status === "PENDING_APPROVAL"
              ? "บันทึกการแก้ไข"
              : "ส่งขออนุมัติ"}
          </Button>
          <div className="grid grid-cols-2 gap-2">
            <ButtonLink
              href={editing ? `/requisitions/${initial!.id}` : "/requisitions"}
              variant="secondary"
            >
              ยกเลิก
            </ButtonLink>
            {(!editing || initial!.status === "DRAFT") && (
              <Button
                variant="secondary"
                loading={save.loading}
                onClick={(e) => submit(e.currentTarget.form!, false)}
              >
                บันทึกร่าง
              </Button>
            )}
          </div>
        </div>
      </aside>
    </form>
  );
}
