"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { Button } from "@/components/ui/button";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import { cn } from "@/components/ui/cn";
import { Icon } from "@/components/ui/icon";
import { useToast } from "@/components/ui/toast";
import { ApiError, apiFetch } from "@/lib/client-api";

type F = "base" | "otAmt" | "allow" | "dil" | "sso" | "tax" | "fund" | "advDed" | "oth" | "reimb";
export interface PayTableRow {
  id: string;
  code: string;
  name: string;
  payType: "MONTHLY" | "DAILY";
  payRate: number;
  days: number;
  units: number;
  leave: string;
  v: Record<F, number>;
  computed: Record<F, number>;
  gross: number;
  net: number;
  overridden: F[];
}
const LABEL: Record<F, string> = { base: "ค่าแรง / เงินเดือน", otAmt: "OT", allow: "เบี้ยเลี้ยง + ค่าตำแหน่ง", dil: "เบี้ยขยัน", sso: "หัก ประกันสังคม", tax: "หัก ภาษี", fund: "หัก กองทุน", advDed: "หัก เงินเบิก", oth: "หัก อื่น ๆ", reimb: "จ่ายคืนค่าใช้จ่าย" };
const FIELDS = Object.keys(LABEL) as F[];
const fmt = (n: number) => n.toLocaleString("th-TH", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const r2 = (n: number) => Math.round(n * 100) / 100;

/**
 * The period's pay, one row per person: who and the working days at the left, money in the middle, net at the right
 * (the figure people check first after their name). Typed-over cells carry a ✎ and the computed figure on hover.
 */
export function PayTable({ rows, month, part, canWrite }: { rows: PayTableRow[]; month: string; part: number; canWrite: boolean }) {
  const router = useRouter();
  const toast = useToast();
  const [edit, setEdit] = useState<PayTableRow | null>(null);
  const [vals, setVals] = useState<Record<F, string>>({} as Record<F, string>);
  const [busy, setBusy] = useState(false);
  const total = (k: F | "gross" | "net") => rows.reduce((n, r) => n + (k === "gross" || k === "net" ? r[k] : r.v[k]), 0);
  const deduct = (r: PayTableRow) => r.v.sso + r.v.tax + r.v.fund + r.v.advDed + r.v.oth;

  const open = (r: PayTableRow) => {
    setEdit(r);
    setVals(Object.fromEntries(FIELDS.map((k) => [k, String(r2(r.v[k]))])) as Record<F, string>);
  };
  const num = (k: F) => Number(vals[k] || 0);
  const gross = edit ? r2(num("base") + num("otAmt") + num("allow") + num("dil")) : 0;
  const net = edit ? r2(gross - num("sso") - num("tax") - num("fund") - num("advDed") - num("oth") + num("reimb")) : 0;
  async function save(reset = false) {
    if (!edit) return;
    setBusy(true);
    try {
      await apiFetch("/api/payroll/adjust", { body: { employeeId: edit.id, month, part, values: reset ? {} : Object.fromEntries(FIELDS.map((k) => [k, num(k)])) } });
      toast({ title: reset ? "คืนค่าที่ระบบคำนวณแล้ว" : `บันทึกตัวเลขของ ${edit.name} แล้ว`, tone: "success" });
      setEdit(null);
      router.refresh();
    } catch (e) {
      toast({ title: "บันทึกไม่สำเร็จ", message: e instanceof ApiError ? e.message : undefined, tone: "error" });
    } finally {
      setBusy(false);
    }
  }

  const cell = (r: PayTableRow, k: F) => {
    const o = r.overridden.includes(k);
    return (
      <td className={cn("whitespace-nowrap px-2.5 py-2 text-right tabular-nums", o && "bg-warning/10")} title={o ? `ระบบคำนวณ ${fmt(r.computed[k])}` : undefined}>
        {r.v[k] ? fmt(r.v[k]) : <span className="text-muted">-</span>}
        {o && <span className="ml-0.5 text-[10px] text-[rgb(var(--warning-ink))]">✎</span>}
      </td>
    );
  };

  return (
    <div className="card spot overflow-hidden">
      <div className="scroll-thin overflow-x-auto">
        <table className="w-full border-collapse text-[13px]">
          <thead>
            <tr className="border-b border-line bg-surface text-[12px] font-semibold text-muted">
              <th className="sticky left-0 z-10 bg-surface px-3 py-2.5 text-left">พนักงาน</th>
              <th className="px-2.5 py-2.5 text-right">วัน</th>
              <th className="px-2.5 py-2.5 text-right">แรง</th>
              <th className="px-2.5 py-2.5 text-right">ค่าแรง</th>
              <th className="px-2.5 py-2.5 text-right">OT</th>
              <th className="px-2.5 py-2.5 text-right">เบี้ยเลี้ยง</th>
              <th className="px-2.5 py-2.5 text-right">เบี้ยขยัน</th>
              <th className="px-2.5 py-2.5 text-right">รวมรายได้</th>
              <th className="px-2.5 py-2.5 text-right">ประกันสังคม</th>
              <th className="px-2.5 py-2.5 text-right">ภาษี</th>
              <th className="px-2.5 py-2.5 text-right">กองทุน</th>
              <th className="px-2.5 py-2.5 text-right">เงินเบิก</th>
              <th className="px-2.5 py-2.5 text-right">หักอื่น</th>
              <th className="px-3 py-2.5 text-right text-fg">สุทธิ</th>
              <th className="px-2 py-2.5" />
            </tr>
          </thead>
          <tbody>
            {rows.map((r) => (
              <tr key={r.id} className="border-b border-line last:border-0 hover:bg-surface-2/50">
                <th scope="row" className="sticky left-0 z-10 min-w-[11rem] bg-panel px-3 py-2 text-left font-normal">
                  <Link href={`/employees/${r.id}`} className="block font-medium hover:text-brand">{r.name}</Link>
                  <span className="font-mono text-[11px] text-muted">
                    {r.code} · {r.payType === "MONTHLY" ? `${fmt(r.payRate)}/เดือน` : `${fmt(r.payRate)}/วัน`}
                  </span>
                  {r.leave && <span className="block text-[11px] text-info">{r.leave}</span>}
                </th>
                <td className="px-2.5 py-2 text-right tabular-nums">{r.days}</td>
                <td className="px-2.5 py-2 text-right tabular-nums">{r.units ? r.units.toLocaleString("th-TH", { maximumFractionDigits: 3 }) : "-"}</td>
                {cell(r, "base")}
                {cell(r, "otAmt")}
                {cell(r, "allow")}
                {cell(r, "dil")}
                <td className="whitespace-nowrap px-2.5 py-2 text-right font-medium tabular-nums">{fmt(r.gross)}</td>
                {cell(r, "sso")}
                {cell(r, "tax")}
                {cell(r, "fund")}
                {cell(r, "advDed")}
                {cell(r, "oth")}
                <td className="whitespace-nowrap px-3 py-2 text-right text-[14px] font-bold tabular-nums">{fmt(r.net)}</td>
                <td className="px-2 py-2 text-right">
                  {canWrite && (
                    <button className="rounded p-1 text-muted hover:bg-surface-2 hover:text-brand" title="แก้ตัวเลข" aria-label={`แก้ตัวเลขของ ${r.name}`} onClick={() => open(r)}>
                      <Icon name="edit" size={15} />
                    </button>
                  )}
                </td>
              </tr>
            ))}
          </tbody>
          <tfoot>
            <tr className="border-t-2 border-line-strong bg-surface font-semibold">
              <td className="sticky left-0 bg-surface px-3 py-2.5">รวม {rows.length} คน</td>
              <td colSpan={2} />
              {(["base", "otAmt", "allow", "dil"] as F[]).map((k) => <td key={k} className="whitespace-nowrap px-2.5 py-2.5 text-right tabular-nums">{fmt(total(k))}</td>)}
              <td className="whitespace-nowrap px-2.5 py-2.5 text-right tabular-nums">{fmt(total("gross"))}</td>
              {(["sso", "tax", "fund", "advDed", "oth"] as F[]).map((k) => <td key={k} className="whitespace-nowrap px-2.5 py-2.5 text-right tabular-nums">{fmt(total(k))}</td>)}
              <td className="whitespace-nowrap px-3 py-2.5 text-right text-[14px] tabular-nums">{fmt(total("net"))}</td>
              <td />
            </tr>
          </tfoot>
        </table>
      </div>
      <ConfirmDialog open={!!edit} title={`แก้ตัวเลขเงินเดือน · ${edit?.name ?? ""}`} description="พิมพ์ตัวเลขใหม่ทับได้เลย ตัวเลขสีเทาใต้ช่อง = ที่ระบบคำนวณ สลิป ใบจ่ายค่าแรง และ CSV จะใช้ตัวเลขนี้" confirmLabel={busy ? "กำลังบันทึก…" : "บันทึก"} loading={busy} size="lg" onCancel={() => setEdit(null)} onConfirm={() => save()}>
        {edit && (
          <div className="space-y-3">
            {edit.payType === "DAILY" && edit.payRate > 0 && (
              <label className="block text-sm">
                <span className="mb-1 block font-medium">จำนวนแรง (× {fmt(edit.payRate)})</span>
                <input className="input w-40" inputMode="decimal" defaultValue={r2(edit.v.base / edit.payRate)} onChange={(e) => setVals((v) => ({ ...v, base: String(r2(Number(e.target.value || 0) * edit.payRate)) }))} />
              </label>
            )}
            <div className="grid gap-3 sm:grid-cols-2">
              {FIELDS.map((k) => (
                <label key={k} className="block text-sm">
                  <span className="mb-1 block font-medium">{LABEL[k]}</span>
                  <input className={cn("input tabular-nums", Math.abs(num(k) - edit.computed[k]) >= 0.005 && "border-warning")} inputMode="decimal" value={vals[k]} onChange={(e) => setVals((v) => ({ ...v, [k]: e.target.value }))} />
                  <small className="text-muted">ระบบคำนวณ {fmt(edit.computed[k])}</small>
                </label>
              ))}
            </div>
            <p className="rounded-lg bg-brand-soft px-3 py-2 text-sm">
              รวมรายได้ <b>{fmt(gross)}</b> · สุทธิ <b>{fmt(net)}</b> บาท
            </p>
            {edit.overridden.length > 0 && (
              <Button variant="ghost" size="sm" disabled={busy} onClick={() => save(true)}>
                คืนค่าที่ระบบคำนวณทั้งหมด
              </Button>
            )}
          </div>
        )}
      </ConfirmDialog>
    </div>
  );
}
