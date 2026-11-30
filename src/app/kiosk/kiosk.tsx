"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { Icon } from "@/components/ui/icon";
import { nameInitial } from "@/lib/attendance";

const TOKEN_KEY = "hr-scan-device";
const QUEUE_KEY = "hr-scan-queue";
type Mode = "AUTO" | "IN" | "OUT";
type Result = { outcome: "ok" | "warn" | "bad"; message: string; employee?: { code: string; fullName: string; department: string | null } };
type Queued = { raw: string; mode: Mode; scannedAt: string };

const read = <T,>(k: string, d: T): T => {
  try {
    const v = localStorage.getItem(k);
    return v ? (JSON.parse(v) as T) : d;
  } catch {
    return d;
  }
};
const write = (k: string, v: unknown) => {
  try {
    localStorage.setItem(k, JSON.stringify(v));
  } catch {}
};

function beep(ok: boolean) {
  try {
    const ctx = new AudioContext();
    const o = ctx.createOscillator();
    const g = ctx.createGain();
    o.frequency.value = ok ? 1046 : 220;
    g.gain.value = 0.15;
    o.connect(g).connect(ctx.destination);
    o.start();
    o.stop(ctx.currentTime + (ok ? 0.15 : 0.4));
  } catch {}
}

/** Decode a QR from pixels with jsQR (loaded only when the camera path needs it). */
async function decode(img: ImageData) {
  const jsQR = (await import("jsqr")).default;
  return jsQR(img.data, img.width, img.height, { inversionAttempts: "dontInvert" })?.data ?? null;
}

/**
 * Entrance scanner. Three ways to read a badge, whichever the device has:
 *  - live camera (needs https or localhost — the browser's rule);
 *  - "ถ่ายรูป QR": the phone's camera app takes a photo, read here (works on plain http);
 *  - a USB/Bluetooth barcode scanner typing into the always-focused box.
 * The server decides in/out and refuses repeats. If the network drops, scans wait in this device and are sent with
 * the time they were read once it is back.
 */
export function Kiosk({ brand }: { brand: string }) {
  const [token, setToken] = useState<string | null>(null);
  const [mode, setMode] = useState<Mode>("AUTO");
  const [now, setNow] = useState("");
  const [today, setToday] = useState("");
  const [result, setResult] = useState<Result | null>(null);
  const [queue, setQueue] = useState<Queued[]>([]);
  const [cam, setCam] = useState<"off" | "on" | "unavailable">("off");
  const [ready, setReady] = useState(false);
  const video = useRef<HTMLVideoElement>(null);
  const input = useRef<HTMLInputElement>(null);
  const photo = useRef<HTMLInputElement>(null);
  const busy = useRef(false);
  const lastRaw = useRef<{ raw: string; at: number }>({ raw: "", at: 0 });
  const clearT = useRef<ReturnType<typeof setTimeout>>(undefined);

  // Pairing: /kiosk?pair=<token> once, then the token lives in this browser and leaves the address bar.
  useEffect(() => {
    const u = new URL(window.location.href);
    const pair = u.searchParams.get("pair");
    if (pair) {
      write(TOKEN_KEY, pair);
      u.searchParams.delete("pair");
      window.history.replaceState(null, "", u.pathname + u.search);
    }
    setToken(read<string | null>(TOKEN_KEY, null));
    setQueue(read<Queued[]>(QUEUE_KEY, []));
    setReady(true);
  }, []);
  useEffect(() => {
    const tick = () => {
      const d = new Date();
      setNow(d.toLocaleTimeString("th-TH", { timeZone: "Asia/Bangkok", hour: "2-digit", minute: "2-digit", second: "2-digit", hourCycle: "h23" }));
      setToday(d.toLocaleDateString("th-TH", { timeZone: "Asia/Bangkok", weekday: "long", day: "numeric", month: "long", year: "numeric" }));
    };
    tick();
    const t = setInterval(tick, 1000);
    return () => clearInterval(t);
  }, []);

  const show = useCallback((r: Result) => {
    setResult(r);
    beep(r.outcome !== "bad");
    clearTimeout(clearT.current);
    clearT.current = setTimeout(() => setResult(null), 7000);
  }, []);

  const send = useCallback(
    async (item: Queued, queued: boolean): Promise<Result | "offline"> => {
      try {
        const res = await fetch("/api/scan", {
          method: "POST",
          headers: { "content-type": "application/json", "x-scan-device": token ?? "" },
          body: JSON.stringify({ raw: item.raw, mode: item.mode, scannedAt: item.scannedAt, queued }),
        });
        const body = await res.json().catch(() => ({}));
        if (res.status === 401) {
          setToken(null);
          return { outcome: "bad", message: body?.error?.message ?? "เครื่องนี้ยังไม่ได้ลงทะเบียน" };
        }
        if (!res.ok) return { outcome: "bad", message: body?.error?.message ?? "บันทึกไม่สำเร็จ" };
        return body as Result;
      } catch {
        return "offline";
      }
    },
    [token],
  );

  const handle = useCallback(
    async (raw: string) => {
      raw = raw.trim();
      if (!raw || busy.current) return;
      if (raw === lastRaw.current.raw && Date.now() - lastRaw.current.at < 4000) return; // the camera sees the same badge again
      lastRaw.current = { raw, at: Date.now() };
      busy.current = true;
      const item = { raw, mode, scannedAt: new Date().toISOString() };
      const r = await send(item, false);
      if (r === "offline") {
        const q = [...read<Queued[]>(QUEUE_KEY, []), item];
        write(QUEUE_KEY, q);
        setQueue(q);
        show({ outcome: "warn", message: "เครือข่ายขัดข้อง — บันทึกไว้ในเครื่องแล้ว จะส่งให้เองเมื่อเชื่อมต่อได้" });
      } else show(r);
      busy.current = false;
      input.current?.focus();
    },
    [mode, send, show],
  );

  // Send what waited offline, oldest first, every 15 s.
  useEffect(() => {
    if (!token) return;
    const flush = async () => {
      let q = read<Queued[]>(QUEUE_KEY, []);
      while (q.length) {
        const r = await send(q[0], true);
        if (r === "offline") break;
        q = q.slice(1);
        write(QUEUE_KEY, q);
      }
      setQueue(q);
    };
    flush();
    const t = setInterval(flush, 15_000);
    return () => clearInterval(t);
  }, [token, send]);

  // Live camera: BarcodeDetector where the browser has it, jsQR otherwise.
  useEffect(() => {
    if (cam !== "on") return;
    let stream: MediaStream | null = null;
    let raf = 0;
    let stop = false;
    const canvas = document.createElement("canvas");
    const Detector = (window as unknown as { BarcodeDetector?: new (o: { formats: string[] }) => { detect: (v: HTMLVideoElement) => Promise<{ rawValue: string }[]> } }).BarcodeDetector;
    const det = Detector ? new Detector({ formats: ["qr_code"] }) : null;
    (async () => {
      try {
        stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: "environment" }, audio: false });
        if (!video.current) return;
        video.current.srcObject = stream;
        await video.current.play();
        const loop = async () => {
          if (stop || !video.current) return;
          const v = video.current;
          if (v.readyState >= 2 && !busy.current) {
            let txt: string | null = null;
            if (det) txt = (await det.detect(v).catch(() => []))[0]?.rawValue ?? null;
            else {
              const w = Math.min(640, v.videoWidth);
              const h = Math.round((v.videoHeight * w) / v.videoWidth);
              canvas.width = w;
              canvas.height = h;
              const ctx = canvas.getContext("2d", { willReadFrequently: true })!;
              ctx.drawImage(v, 0, 0, w, h);
              txt = await decode(ctx.getImageData(0, 0, w, h));
            }
            if (txt) await handle(txt);
          }
          raf = window.setTimeout(loop, 250);
        };
        loop();
      } catch {
        setCam("unavailable");
      }
    })();
    return () => {
      stop = true;
      clearTimeout(raf);
      stream?.getTracks().forEach((t) => t.stop());
    };
  }, [cam, handle]);

  async function fromPhoto(f: File | undefined) {
    if (!f) return;
    const bmp = await createImageBitmap(f);
    const w = Math.min(1280, bmp.width);
    const h = Math.round((bmp.height * w) / bmp.width);
    const c = document.createElement("canvas");
    c.width = w;
    c.height = h;
    const ctx = c.getContext("2d")!;
    ctx.drawImage(bmp, 0, 0, w, h);
    const txt = await decode(ctx.getImageData(0, 0, w, h));
    if (txt) await handle(txt);
    else show({ outcome: "bad", message: "อ่าน QR จากรูปไม่ได้ ลองถ่ายใหม่ให้ QR ชัดและเต็มกรอบ" });
    if (photo.current) photo.current.value = "";
  }

  const canLive = typeof window !== "undefined" && window.isSecureContext && !!navigator.mediaDevices?.getUserMedia;
  const tone = result?.outcome === "ok" ? "bg-success text-white" : result?.outcome === "warn" ? "bg-warning text-white" : result ? "bg-danger text-white" : "bg-panel text-fg";

  if (ready && !token)
    return (
      <main className="flex min-h-screen items-center justify-center bg-[#040914] p-6 text-center text-white">
        <div className="max-w-md">
          <Icon name="device" size={48} className="mx-auto text-sky-300" />
          <h1 className="mt-4 text-2xl font-bold">เครื่องนี้ยังไม่ได้ลงทะเบียนเป็นเครื่องสแกน</h1>
          <p className="mt-3 text-white/70">ให้ HR เปิดเมนู สแกน QR ลงเวลา → ลงทะเบียนเครื่อง แล้วเปิดลิงก์ที่ได้บนเครื่องนี้ หรือสแกน QR ลงทะเบียนด้วยเครื่องนี้</p>
        </div>
      </main>
    );

  return (
    <main className="flex min-h-screen flex-col bg-bg" onClick={() => input.current?.focus()}>
      <header className="flex flex-wrap items-center justify-between gap-3 bg-gradient-to-r from-[#0b1b4a] to-[#1d46be] px-6 py-4 text-white">
        <div>
          <p className="text-sm text-white/70">{brand} · เครื่องสแกนลงเวลา</p>
          <p className="text-lg font-semibold">{today}</p>
        </div>
        <p className="font-mono text-4xl font-bold tabular-nums">{now}</p>
      </header>

      <div className="grid flex-1 gap-6 p-6 lg:grid-cols-2">
        <section className="flex flex-col gap-4">
          <div className="grid grid-cols-3 gap-2" role="radiogroup" aria-label="โหมด">
            {(["AUTO", "IN", "OUT"] as Mode[]).map((m) => (
              <button key={m} role="radio" aria-checked={mode === m} onClick={() => setMode(m)} className={`h-12 rounded-xl text-base font-semibold ring-1 ring-inset ${mode === m ? "bg-brand text-white ring-brand" : "bg-panel text-fg ring-line"}`}>
                {m === "AUTO" ? "อัตโนมัติ" : m === "IN" ? "เข้างาน" : "ออกงาน"}
              </button>
            ))}
          </div>
          <div className="relative flex aspect-video items-center justify-center overflow-hidden rounded-2xl bg-slate-900">
            {cam === "on" ? (
              <video ref={video} className="h-full w-full object-cover" muted playsInline />
            ) : (
              <div className="p-6 text-center text-white/80">
                <Icon name="qr" size={56} className="mx-auto" />
                <p className="mt-3">ยื่นบัตรให้เครื่องยิง QR หรือเปิดกล้อง</p>
                {cam === "unavailable" && <p className="mt-2 text-sm text-amber-300">เปิดกล้องไม่ได้ — ใช้ปุ่ม “ถ่ายรูป QR” แทน</p>}
              </div>
            )}
            {cam === "on" && <span className="pointer-events-none absolute inset-[18%] rounded-2xl border-4 border-white/70" aria-hidden="true" />}
          </div>
          <div className="grid grid-cols-2 gap-2">
            {canLive ? (
              <button onClick={() => setCam(cam === "on" ? "off" : "on")} className="h-12 rounded-xl bg-panel font-semibold ring-1 ring-inset ring-line">
                {cam === "on" ? "ปิดกล้อง" : "เปิดกล้องสแกน"}
              </button>
            ) : (
              <span className="flex items-center justify-center rounded-xl bg-surface px-3 text-center text-xs text-muted">กล้องสดต้องเปิดผ่าน https</span>
            )}
            <label className="flex h-12 cursor-pointer items-center justify-center gap-2 rounded-xl bg-panel font-semibold ring-1 ring-inset ring-line">
              <Icon name="image" size={18} /> ถ่ายรูป QR
              <input ref={photo} type="file" accept="image/*" capture="environment" className="sr-only" onChange={(e) => fromPhoto(e.target.files?.[0])} />
            </label>
          </div>
          <form
            onSubmit={(e) => {
              e.preventDefault();
              const v = input.current?.value ?? "";
              if (input.current) input.current.value = "";
              handle(v);
            }}
          >
            <label className="block text-xs text-muted">
              ช่องรับจากเครื่องยิง QR (USB) — คลิกที่ใดก็ได้บนหน้าจอเพื่อให้พร้อมรับ
              <input ref={input} autoFocus autoComplete="off" className="input mt-1" aria-label="รหัสจากเครื่องยิง QR" />
            </label>
          </form>
          {queue.length > 0 && (
            <p className="rounded-lg bg-warning/15 px-3 py-2 text-sm text-[rgb(var(--warning-ink))]">รอส่ง {queue.length} รายการ (เครือข่ายขัดข้อง) — ระบบจะส่งให้เอง</p>
          )}
        </section>

        <section aria-live="assertive" className={`flex min-h-[18rem] flex-col items-center justify-center rounded-2xl p-8 text-center shadow-card transition-colors ${tone}`}>
          {result ? (
            <>
              {result.employee ? (
                <>
                  <span className="flex h-24 w-24 items-center justify-center rounded-full bg-white/20 text-4xl font-bold">{nameInitial(result.employee.fullName)}</span>
                  <p className="mt-4 text-3xl font-bold">{result.employee.fullName}</p>
                  <p className="mt-1 opacity-90">
                    {result.employee.code}
                    {result.employee.department ? ` · ${result.employee.department}` : ""}
                  </p>
                </>
              ) : (
                <Icon name="alert" size={56} />
              )}
              <p className="mt-4 text-2xl font-semibold">{result.message}</p>
            </>
          ) : (
            <>
              <Icon name="idcard" size={64} className="text-muted" />
              <p className="mt-4 text-xl text-muted">รอสแกน QR บนบัตรพนักงาน</p>
            </>
          )}
        </section>
      </div>
    </main>
  );
}
