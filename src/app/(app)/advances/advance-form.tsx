"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { Button } from "@/components/ui/button";
import { Icon } from "@/components/ui/icon";
import { useToast } from "@/components/ui/toast";
import { ApiError, apiFetch, newKey } from "@/lib/client-api";
import type { Option } from "@/lib/options";

export function AdvanceForm({ employees, today }: { employees: Option[]; today: string }) {
  const router = useRouter();
  const toast = useToast();
  const [employeeId, setEmployeeId] = useState("");
  const [date, setDate] = useState(today);
  const [amount, setAmount] = useState("");
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  return (
    <form
      className="grid gap-3 sm:grid-cols-2"
      onSubmit={async (e) => {
        e.preventDefault();
        setBusy(true);
        try {
          const r = await apiFetch<{ docNo: string }>("/api/advances", { body: { employeeId, date, amount: Number(amount), note }, idempotencyKey: newKey() });
          toast({ title: `บันทึกเงินเบิก ${r.docNo} แล้ว`, message: "หักในงวดของวันที่เบิก", tone: "success" });
          setAmount("");
          setNote("");
          router.refresh();
        } catch (err) {
          toast({ title: "บันทึกไม่สำเร็จ", message: err instanceof ApiError ? err.message : undefined, tone: "error" });
        } finally {
          setBusy(false);
        }
      }}
    >
      <label className="text-sm sm:col-span-2">
        <span className="mb-1 block font-semibold">พนักงาน</span>
        <select className="input" value={employeeId} onChange={(e) => setEmployeeId(e.target.value)} required>
          <option value="">— เลือกพนักงาน —</option>
          {employees.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
        </select>
      </label>
      <label className="text-sm">
        <span className="mb-1 block font-semibold">วันที่เบิก</span>
        <input type="date" className="input" value={date} onChange={(e) => setDate(e.target.value)} />
      </label>
      <label className="text-sm">
        <span className="mb-1 block font-semibold">จำนวนเงิน (บาท)</span>
        <input className="input" inputMode="decimal" value={amount} onChange={(e) => setAmount(e.target.value)} required />
      </label>
      <label className="text-sm sm:col-span-2">
        <span className="mb-1 block font-semibold">หมายเหตุ</span>
        <input className="input" value={note} onChange={(e) => setNote(e.target.value)} maxLength={300} />
      </label>
      <Button type="submit" disabled={busy || !employeeId || !(Number(amount) > 0)} className="sm:col-span-2">
        <Icon name="plus" size={15} /> บันทึกเงินเบิก
      </Button>
    </form>
  );
}

export function DeleteAdvance({ id, label }: { id: string; label: string }) {
  const router = useRouter();
  const toast = useToast();
  return (
    <button
      className="rounded p-1 text-muted hover:bg-danger/10 hover:text-danger"
      aria-label={`ลบ ${label}`}
      onClick={async () => {
        if (!window.confirm(`ลบเงินเบิก ${label}?`)) return;
        try {
          await apiFetch(`/api/advances/${id}`, { method: "DELETE" });
          toast({ title: "ลบแล้ว", tone: "success" });
          router.refresh();
        } catch (e) {
          toast({ title: "ลบไม่สำเร็จ", message: e instanceof ApiError ? e.message : undefined, tone: "error" });
        }
      }}
    >
      <Icon name="trash" size={15} />
    </button>
  );
}
