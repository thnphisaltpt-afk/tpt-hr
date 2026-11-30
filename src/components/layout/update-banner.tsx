"use client";

import { useEffect, useState } from "react";
import { Button } from "@/components/ui/button";
import { Icon } from "@/components/ui/icon";
import { ApiError, apiFetch } from "@/lib/client-api";
import type { UpdateInfo } from "@/services/updater";

const HIDE_KEY = "hr-update-hidden";

/**
 * "มีรุ่นใหม่" bar for administrators: what changed, and a button that updates the main machine and restarts it.
 * While it restarts (1–3 minutes, longer when packages change) the page waits and reloads itself on the new version.
 */
export function UpdateBanner() {
  const [info, setInfo] = useState<UpdateInfo | null>(null);
  const [phase, setPhase] = useState<"idle" | "confirm" | "updating" | "failed">("idle");
  const [msg, setMsg] = useState("");
  const [open, setOpen] = useState(false);
  const [hidden, setHidden] = useState<string | null>(null);

  useEffect(() => {
    try { setHidden(sessionStorage.getItem(HIDE_KEY)); } catch { /* private mode */ }
    apiFetch<UpdateInfo>("/api/system/update", { method: "GET" }).then(setInfo).catch(() => undefined);
  }, []);

  // While updating: wait for the server to come back on a different version, then reload.
  useEffect(() => {
    if (phase !== "updating" || !info) return;
    const started = Date.now();
    let stop = false;
    const tick = async () => {
      if (stop) return;
      try {
        const r = await fetch("/api/version", { cache: "no-store" });
        if (r.ok) {
          const v = (await r.json()) as { version: string };
          if (v.version !== info.current) { window.location.reload(); return; }
          // Same version and up for a while: the script may have failed and started the old one again.
          if (Date.now() - started > 90_000) {
            const s = await apiFetch<UpdateInfo>("/api/system/update", { method: "GET" }).catch(() => null);
            if (s?.last?.state === "failed") { setPhase("failed"); setMsg(s.last.message ?? "อัปเดตไม่สำเร็จ"); return; }
            if (s?.last?.state === "done") { window.location.reload(); return; }
          }
        }
      } catch { /* restarting */ }
      if (Date.now() - started > 20 * 60_000) { setPhase("failed"); setMsg("รอนานเกินไป — ตรวจที่เครื่องหลัก หรือกดไอคอน \"ระบบ HR TPT\""); return; }
      setTimeout(tick, 4000);
    };
    const t = setTimeout(tick, 8000);
    return () => { stop = true; clearTimeout(t); };
  }, [phase, info]);

  if (phase === "updating")
    return (
      <div className="fixed inset-0 z-[100] flex items-center justify-center bg-fg/40 backdrop-blur-sm" role="alertdialog" aria-live="polite">
        <div className="mx-4 max-w-md rounded-xl bg-panel p-6 text-center shadow-lg">
          <div className="mx-auto mb-3 h-10 w-10 animate-spin rounded-full border-4 border-brand/20 border-t-brand" />
          <p className="text-lg font-semibold">กำลังอัปเดตเป็นรุ่น {info?.latest ?? "ล่าสุด"}</p>
          <p className="mt-1 text-sm text-muted">ระบบจะปิดและเปิดใหม่เอง ปกติ 1–3 นาที (ถ้ามีแพ็กเกจใหม่อาจนานกว่านั้น) หน้านี้จะโหลดใหม่ให้เองเมื่อเสร็จ ข้อมูลไม่หาย</p>
        </div>
      </div>
    );

  if (!info || info.mode === "unsupported") return null;
  if (phase === "failed")
    return <Bar tone="danger"><Icon name="alert" size={16} /><span className="flex-1">อัปเดตไม่สำเร็จ: {msg}</span><Button size="sm" variant="ghost" onClick={() => setPhase("idle")}>ปิด</Button></Bar>;
  if (info.mode === "not-setup")
    return hidden === "setup" ? null : (
      <Bar tone="warning">
        <Icon name="info" size={16} />
        <span className="flex-1">ยังอัปเดตจากหน้าเว็บไม่ได้ — กดไอคอน <b>&quot;อัปเดตระบบ HR&quot;</b> บนเครื่องหลักหนึ่งครั้ง (ติดตั้ง Git และล็อกอิน GitHub) หลังจากนั้นจะมีปุ่มอัปเดตที่นี่</span>
        <Button size="sm" variant="ghost" onClick={() => { setHidden("setup"); try { sessionStorage.setItem(HIDE_KEY, "setup"); } catch { /* */ } }}>ซ่อน</Button>
      </Bar>
    );
  if (!info.available || hidden === info.latest) return null;

  return (
    <Bar tone="brand">
      <Icon name="download" size={16} />
      <div className="min-w-0 flex-1">
        <button type="button" className="text-left" onClick={() => setOpen((x) => !x)} aria-expanded={open}>
          <b>มีรุ่นใหม่ {info.latest}</b> <span className="text-muted">(ตอนนี้ {info.current})</span>
          {info.releases[0] && <span className="ml-1">· {info.releases[0].title}</span>}
          {info.releases.length > 1 && <span className="ml-1 text-muted underline">และอีก {info.releases.length - 1} รายการ</span>}
        </button>
        {open && (
          <ul className="mt-1.5 list-disc pl-5 text-[12.5px]">
            {info.releases.map((r) => <li key={r.version}><b>{r.version}</b> {r.title}</li>)}
          </ul>
        )}
        {phase === "confirm" && <p className="mt-1.5 text-[12.5px] font-semibold text-danger">ระหว่างอัปเดต (1–3 นาที) ทุกเครื่องรวมถึงเครื่องสแกนจะใช้ระบบไม่ได้ ควรอัปเดตช่วงที่ไม่มีคนสแกน</p>}
      </div>
      {phase === "confirm" ? (
        <span className="flex gap-1.5">
          <Button size="sm" onClick={async () => {
            try { await apiFetch("/api/system/update", { body: {} }); setPhase("updating"); }
            catch (e) { setPhase("failed"); setMsg(e instanceof ApiError ? e.message : "เริ่มอัปเดตไม่ได้"); }
          }}>ยืนยัน อัปเดตเลย</Button>
          <Button size="sm" variant="ghost" onClick={() => setPhase("idle")}>ไว้ทีหลัง</Button>
        </span>
      ) : (
        <span className="flex gap-1.5">
          <Button size="sm" onClick={() => setPhase("confirm")}>อัปเดตตอนนี้</Button>
          <Button size="sm" variant="ghost" onClick={() => { setHidden(info.latest!); try { sessionStorage.setItem(HIDE_KEY, info.latest!); } catch { /* */ } }}>ซ่อน</Button>
        </span>
      )}
    </Bar>
  );
}

function Bar({ tone, children }: { tone: "brand" | "warning" | "danger"; children: React.ReactNode }) {
  const c = { brand: "border-brand/30 bg-brand/5", warning: "border-warning/40 bg-warning/10", danger: "border-danger/40 bg-danger/10" }[tone];
  return <div className={`mb-4 flex flex-wrap items-start gap-2.5 rounded-lg border px-3.5 py-2.5 text-sm ${c}`} role="status">{children}</div>;
}
