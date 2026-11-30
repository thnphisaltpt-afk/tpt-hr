"use client";

import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { Button } from "@/components/ui/button";
import { Icon } from "@/components/ui/icon";
import { TimeInput } from "@/components/ui/time-input";
import { useToast } from "@/components/ui/toast";
import { ApiError, apiFetch, newKey } from "@/lib/client-api";
import { DAY_REASONS } from "@/lib/attendance";
import type { Option } from "@/lib/options";

type Gps = { state: "idle" | "asking" | "ok" | "none"; lat?: number; lng?: number; note?: string };

/**
 * The clock-in box. Read top-down: who (yourself, or a chosen person for HR), where, then the two big buttons.
 * GPS is asked for when the page opens; without it (plain http on the LAN, or refused) the entry is still recorded,
 * just without a position. HR also gets date/time (backdating) and แรง.
 */
export function ClockPanel({
  me,
  writer,
  employees,
  sites,
  defaultSiteId,
  today,
  preselect,
}: {
  me: { id: string; code: string; fullName: string; in: string | null; out: string | null } | null;
  writer: boolean;
  employees: Option[];
  sites: Option[];
  defaultSiteId: string;
  today: string;
  preselect?: string;
}) {
  const router = useRouter();
  const toast = useToast();
  const [now, setNow] = useState("");
  const [gps, setGps] = useState<Gps>({ state: "idle" });
  const [employeeId, setEmployeeId] = useState(preselect ?? (writer ? "" : (me?.id ?? "")));
  const [siteId, setSiteId] = useState(defaultSiteId);
  const [workDate, setWorkDate] = useState(today);
  const [time, setTime] = useState("");
  const [reason, setReason] = useState("");
  const [note, setNote] = useState("");
  const [units, setUnits] = useState("");
  const [busy, setBusy] = useState<"IN" | "OUT" | null>(null);
  const [last, setLast] = useState<{ ok: boolean; text: string } | null>(null);

  useEffect(() => {
    const tick = () => setNow(new Date().toLocaleTimeString("th-TH", { timeZone: "Asia/Bangkok", hour: "2-digit", minute: "2-digit", second: "2-digit", hourCycle: "h23" }));
    tick();
    const t = setInterval(tick, 1000);
    return () => clearInterval(t);
  }, []);
  useEffect(() => {
    if (!("geolocation" in navigator) || !window.isSecureContext) {
      setGps({ state: "none", note: "เครื่องนี้อ่านตำแหน่งไม่ได้ (ต้องเปิดผ่าน https) ระบบจะบันทึกโดยไม่มีพิกัด" });
      return;
    }
    setGps({ state: "asking" });
    navigator.geolocation.getCurrentPosition(
      (p) => setGps({ state: "ok", lat: p.coords.latitude, lng: p.coords.longitude }),
      () => setGps({ state: "none", note: "ไม่ได้รับอนุญาตให้อ่านตำแหน่ง ระบบจะบันทึกโดยไม่มีพิกัด" }),
      { timeout: 8000, enableHighAccuracy: true },
    );
  }, []);

  async function go(kind: "IN" | "OUT") {
    setBusy(kind);
    setLast(null);
    try {
      const forOther = writer && employeeId && employeeId !== me?.id;
      const backdated = writer && (workDate !== today || time);
      const r = await apiFetch<{ employee: { fullName: string }; time: string; status: string; siteName: string | null; distanceM: number | null; outsideRadius: boolean }>("/api/time", {
        body: {
          kind,
          ...(forOther ? { employeeId } : {}),
          ...(backdated ? { workDate, ...(time ? { time } : {}) } : {}),
          siteId: siteId || undefined,
          reason: reason || null,
          note: note || null,
          latitude: gps.lat ?? null,
          longitude: gps.lng ?? null,
          ...(writer && units !== "" ? { workUnits: Number(units) } : {}),
        },
        idempotencyKey: newKey(),
      });
      const where = r.distanceM != null ? ` · ห่างไซต์ ${r.distanceM.toLocaleString("th-TH")} ม.${r.outsideRadius ? " (นอกรัศมี)" : ""}` : "";
      const text = `${r.employee.fullName} · ${kind === "IN" ? "เข้างาน" : "ออกงาน"} ${r.time} น. · ${r.status}${where}`;
      setLast({ ok: r.status === "ปกติ" && !r.outsideRadius, text });
      toast({ title: kind === "IN" ? "ลงเวลาเข้างานแล้ว" : "ลงเวลาออกงานแล้ว", message: text, tone: "success" });
      setTime("");
      setUnits("");
      router.refresh();
    } catch (e) {
      setLast({ ok: false, text: e instanceof ApiError ? e.message : "บันทึกไม่สำเร็จ กรุณาลองใหม่" });
    } finally {
      setBusy(null);
    }
  }

  const label = "mb-1.5 block text-[13px] font-semibold text-fg";
  return (
    <section className="card p-5" aria-label="ลงเวลา">
      <div className="mb-4 flex flex-wrap items-end justify-between gap-3">
        <div>
          <p className="text-xs text-muted">เวลาตอนนี้</p>
          <p className="font-mono text-[32px] font-bold leading-none tabular-nums text-fg">{now || "--:--:--"}</p>
        </div>
        <p className={`flex items-center gap-1.5 text-xs ${gps.state === "ok" ? "text-[rgb(var(--success-ink))]" : "text-muted"}`}>
          <Icon name="pin" size={14} />
          {gps.state === "ok" ? "อ่านตำแหน่ง GPS แล้ว" : gps.state === "asking" ? "กำลังอ่านตำแหน่ง…" : gps.note}
        </p>
      </div>

      <div className="grid gap-4 sm:grid-cols-2">
        {writer ? (
          <label className="sm:col-span-2">
            <span className={label}>พนักงาน</span>
            <select className="input" value={employeeId} onChange={(e) => setEmployeeId(e.target.value)}>
              <option value="">{me ? `ตัวเอง (${me.fullName})` : "— เลือกพนักงาน —"}</option>
              {employees.map((o) => (
                <option key={o.value} value={o.value}>
                  {o.label}
                </option>
              ))}
            </select>
          </label>
        ) : (
          <div className="sm:col-span-2">
            <span className={label}>พนักงาน</span>
            <p className="rounded-md border border-line bg-surface px-3 py-2 text-sm font-medium">{me ? `${me.code} · ${me.fullName}` : "บัญชีนี้ยังไม่ได้ผูกกับแฟ้มพนักงาน กรุณาติดต่อฝ่ายบุคคล"}</p>
          </div>
        )}
        <label>
          <span className={label}>สถานที่ทำงานวันนี้</span>
          <select className="input" value={siteId} onChange={(e) => setSiteId(e.target.value)}>
            {sites.map((o) => (
              <option key={o.value} value={o.value}>
                {o.label}
              </option>
            ))}
          </select>
        </label>
        <label>
          <span className={label}>เหตุออกระหว่างวัน / ลาครึ่งวัน</span>
          <select className="input" value={reason} onChange={(e) => setReason(e.target.value)}>
            <option value="">ปกติ</option>
            {DAY_REASONS.map((r) => (
              <option key={r} value={r}>
                {r}
              </option>
            ))}
          </select>
        </label>
        {writer && (
          <>
            <label>
              <span className={label}>วันที่</span>
              <input type="date" className="input" value={workDate} max={today} onChange={(e) => setWorkDate(e.target.value)} />
            </label>
            <div className="grid grid-cols-2 gap-3">
              <label>
                <span className={label}>เวลา</span>
                <TimeInput value={time} onChange={setTime} placeholder="ตอนนี้" />
              </label>
              <label>
                <span className={label}>แรง</span>
                <input className="input" inputMode="decimal" placeholder="คิดจากเวลา" value={units} onChange={(e) => setUnits(e.target.value)} />
              </label>
            </div>
          </>
        )}
        <label className="sm:col-span-2">
          <span className={label}>หมายเหตุ</span>
          <input className="input" value={note} onChange={(e) => setNote(e.target.value)} placeholder="ถ้ามี" maxLength={300} />
        </label>
      </div>

      <div className="mt-5 grid grid-cols-2 gap-3">
        <Button className="h-14 bg-success text-base hover:bg-success/90" disabled={!!busy || (!writer && !me)} onClick={() => go("IN")}>
          <Icon name="pin" size={18} /> {busy === "IN" ? "กำลังบันทึก…" : "ลงเวลาเข้างาน"}
        </Button>
        <Button className="h-14 text-base" variant="danger" disabled={!!busy || (!writer && !me)} onClick={() => go("OUT")}>
          {busy === "OUT" ? "กำลังบันทึก…" : "ลงเวลาออกงาน"} <Icon name="logout" size={18} />
        </Button>
      </div>
      {last && (
        <p role="status" className={`mt-3 rounded-lg px-3 py-2 text-sm ${last.ok ? "bg-success/10 text-[rgb(var(--success-ink))]" : "bg-warning/15 text-[rgb(var(--warning-ink))]"}`}>
          {last.text}
        </p>
      )}
    </section>
  );
}
