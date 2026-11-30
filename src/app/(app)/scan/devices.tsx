"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { useToast } from "@/components/ui/toast";
import { ApiError, apiFetch, newKey } from "@/lib/client-api";
import type { Option } from "@/lib/options";

export interface DeviceRow {
  id: string;
  name: string;
  site: string;
  isActive: boolean;
  lastSeen: string | null;
  skewMin: number | null;
  scans: number;
}

/**
 * Scanner devices. Registering gives a one-time pairing link (also as a QR to scan with the tablet itself); the link
 * is shown once and only its hash is kept. "ใช้เครื่องนี้" pairs the browser HR is using right now.
 */
export function Devices({ rows, sites }: { rows: DeviceRow[]; sites: Option[] }) {
  const router = useRouter();
  const toast = useToast();
  const [name, setName] = useState("");
  const [siteId, setSiteId] = useState(sites[0]?.value ?? "");
  const [paired, setPaired] = useState<{ name: string; link: string; qr: string } | null>(null);
  const [busy, setBusy] = useState(false);

  async function register(thisDevice: boolean) {
    setBusy(true);
    try {
      const r = await apiFetch<{ name: string; token: string }>("/api/scan/devices", { body: { name: name || (thisDevice ? "เครื่องนี้" : ""), siteId }, idempotencyKey: newKey() });
      const link = `${window.location.origin}/kiosk?pair=${encodeURIComponent(r.token)}`;
      if (thisDevice) {
        window.location.href = link;
        return;
      }
      const QR = (await import("qrcode")).default;
      setPaired({ name: r.name, link, qr: await QR.toDataURL(link, { margin: 1, width: 240 }) });
      setName("");
      router.refresh();
    } catch (e) {
      toast({ title: "ลงทะเบียนไม่สำเร็จ", message: e instanceof ApiError ? e.message : undefined, tone: "error" });
    } finally {
      setBusy(false);
    }
  }
  async function setActive(id: string, isActive: boolean) {
    try {
      await apiFetch(`/api/scan/devices/${id}`, { method: "PUT", body: { isActive } });
      toast({ title: isActive ? "เปิดใช้เครื่องแล้ว" : "ยกเลิกเครื่องแล้ว — สแกนจากเครื่องนี้ไม่ได้ทันที", tone: "success" });
      router.refresh();
    } catch (e) {
      toast({ title: "ไม่สำเร็จ", message: e instanceof ApiError ? e.message : undefined, tone: "error" });
    }
  }

  return (
    <section className="card p-5" aria-labelledby="dev-h">
      <h2 id="dev-h" className="text-[15px] font-semibold">เครื่องสแกน</h2>
      <p className="mt-0.5 text-xs text-muted">ทุกเครื่องส่งเวลาเข้าเครื่องหลักทันที ใช้กี่เครื่องพร้อมกันก็ได้</p>
      <ul className="mt-4 divide-y divide-line">
        {rows.length === 0 && <li className="py-3 text-sm text-muted">ยังไม่มีเครื่องสแกน</li>}
        {rows.map((d) => (
          <li key={d.id} className="flex items-center gap-3 py-2.5">
            <span className="min-w-0 flex-1">
              <span className="block truncate font-medium">{d.name}</span>
              <span className="block text-xs text-muted">
                {d.site} · ใช้ล่าสุด {d.lastSeen ?? "ยังไม่เคยสแกน"} · {d.scans.toLocaleString("th-TH")} ครั้ง
                {d.skewMin != null && Math.abs(d.skewMin) >= 2 && <span className="text-[rgb(var(--warning-ink))]"> · นาฬิกาเครื่องคลาด {Math.abs(d.skewMin)} นาที</span>}
              </span>
            </span>
            {d.isActive ? <Badge tone="success">ใช้งาน</Badge> : <Badge tone="neutral">ยกเลิกแล้ว</Badge>}
            <Button size="sm" variant={d.isActive ? "ghost" : "secondary"} onClick={() => setActive(d.id, !d.isActive)}>
              {d.isActive ? "ยกเลิก" : "เปิดใช้"}
            </Button>
          </li>
        ))}
      </ul>
      <div className="mt-4 grid gap-3 border-t border-line pt-4 sm:grid-cols-2">
        <label className="text-sm">
          <span className="mb-1 block font-semibold">ชื่อเครื่อง</span>
          <input className="input" value={name} onChange={(e) => setName(e.target.value)} placeholder="เช่น แท็บเล็ตประตูโรงงาน 3" maxLength={60} />
        </label>
        <label className="text-sm">
          <span className="mb-1 block font-semibold">ไซต์</span>
          <select className="input" value={siteId} onChange={(e) => setSiteId(e.target.value)}>
            {sites.map((s) => (
              <option key={s.value} value={s.value}>
                {s.label}
              </option>
            ))}
          </select>
        </label>
        <Button disabled={busy || !name.trim()} onClick={() => register(false)}>
          ลงทะเบียนเครื่องใหม่
        </Button>
        <Button variant="secondary" disabled={busy} onClick={() => register(true)}>
          ใช้เครื่องนี้เป็นเครื่องสแกน
        </Button>
      </div>
      {paired && (
        <div className="mt-4 rounded-xl border border-brand/30 bg-brand-soft p-4 text-center" data-testid="pairing">
          <p className="font-semibold">เปิดลิงก์นี้บนเครื่อง “{paired.name}” (ใช้ได้ครั้งเดียว แสดงแค่ตอนนี้)</p>
          {/* eslint-disable-next-line @next/next/no-img-element -- data URL made in the browser */}
          <img src={paired.qr} alt="QR ลงทะเบียนเครื่อง" className="mx-auto mt-3 h-48 w-48 rounded-lg bg-white p-2" />
          <p className="mt-2 break-all font-mono text-xs" data-testid="pair-link">{paired.link}</p>
          <Button size="sm" variant="ghost" className="mt-2" onClick={() => setPaired(null)}>
            ปิด
          </Button>
          <p className="mt-2 text-xs text-muted">สแกน QR นี้ด้วยกล้องของแท็บเล็ต/มือถือที่จะใช้เป็นเครื่องสแกน</p>
        </div>
      )}
    </section>
  );
}
