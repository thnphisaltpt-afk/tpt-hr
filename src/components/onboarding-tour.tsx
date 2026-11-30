"use client";

import { useRouter } from "next/navigation";
import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
} from "react";
import { buttonClass } from "@/components/ui/button";
import { Icon } from "@/components/ui/icon";
import { apiFetch } from "@/lib/client-api";
import { afterLaunch } from "@/lib/launch-gate";
import { speakText, stopReading } from "@/components/manual/reader";

/**
 * First-run tour: the screen dims, one part of the app stays lit, and a card explains it; Next / Back / Skip.
 * Starts by itself until the user finishes or skips it once (saved on the account, so other devices skip it too),
 * and again from the user menu or the manual page ("em-tour" event). Steps depend on what the user may do.
 */

export const TOUR_EVENT = "em-tour";
export const startTour = () => window.dispatchEvent(new Event(TOUR_EVENT));

interface Step {
  id: string;
  /** Candidate elements, first visible one wins; none visible → the card is shown in the middle of the screen. */
  target?: string[];
  title: string;
  body: string;
}

interface TourContext {
  name: string;
  brand: string;
  can: (p: string) => boolean;
  has: (href: string) => boolean;
}

const link = (href: string) => [
  `aside a[href="${href}"]`,
  `aside a[data-match~="${href}"]`,
];

function stepsFor(c: TourContext): Step[] {
  // Role-specific stops: the most important things this user does, at most four.
  const role: Step[] = [];
  const add = (ok: boolean, s: Step) => ok && role.length < 4 && role.push(s);
  add(c.can("requisition:approve") && c.has("/requisitions"), {
    id: "approve",
    target: link("/requisitions"),
    title: "อนุมัติใบเบิก",
    body: "ใบเบิกที่รอคุณอนุมัติจะอยู่ในเมนูนี้ และแจ้งที่กระดิ่งด้วย เปิดใบเบิก ตรวจรายการ แล้วกด “อนุมัติ” — มีหลายใบ กด “อนุมัติหลายใบ” เพื่อติ๊กเลือกแล้วอนุมัติครั้งเดียว",
  });
  add(!c.can("requisition:approve") && c.has("/requisitions"), {
    id: "requisition",
    target: link("/requisitions"),
    title: "เบิกวัสดุและอุปกรณ์",
    body: "ต้องการของไปใช้งาน กด “สร้างใบเบิก” เลือกวัสดุ ใส่จำนวน แล้วกด “ส่งขออนุมัติ” — เบิกชุดเดิมบ่อย บันทึกเป็น “ชุดเบิกประจำ” หรือกด “ทำซ้ำใบนี้” จากใบเก่าได้",
  });
  add(c.can("stock:issue") && c.has("/materials"), {
    id: "stock",
    target: link("/materials"),
    title: "คลังวัสดุ",
    body: "ดูยอดคงเหลือ จ่ายของตามใบเบิก และรับของเข้าคลัง — ตั้งขั้นต่ำทีละหลายรายการได้ที่ “แก้ไขหลายรายการ” หรือนำเข้าจาก Excel แล้วระบบจะเตือนเมื่อของใกล้หมด",
  });
  add(c.has("/maintenance"), {
    id: "repair",
    target: link("/maintenance"),
    title: c.can("maintenance:work") ? "งานซ่อม" : "แจ้งซ่อม",
    body: c.can("maintenance:work")
      ? "รับงานซ่อม อัปเดตสถานะ และเบิกอะไหล่จากคลังได้จากหน้าใบแจ้งซ่อม อุปกรณ์ที่ถึงรอบบำรุงรักษาจะขึ้นด้านบนของหน้านี้ พร้อมปุ่มเปิดใบงาน"
      : "อุปกรณ์หรือรถเสีย กด “แจ้งซ่อม” แล้วระบุอาการ ช่างจะรับงานต่อ และคุณติดตามสถานะได้ที่เมนูนี้",
  });
  add(c.can("po:write") && c.has("/purchase-orders"), {
    id: "po",
    target: link("/purchase-orders"),
    title: "จัดซื้อ",
    body: "สร้างใบสั่งซื้อ และเมื่อของมาถึงให้กด “รับสินค้า” ยอดในคลังจะเพิ่มขึ้นทันที — ปุ่ม “สั่งซื้อจากของใกล้หมด” สร้างใบสั่งซื้อจากวัสดุที่ใกล้หมดให้ แยกใบตามร้าน",
  });
  add(c.can("vehicle:manage") && c.has("/vehicles"), {
    id: "vehicles",
    target: link("/vehicles"),
    title: "รถยนต์",
    body: "กรอกวันหมดอายุภาษี พ.ร.บ. ประกัน และรอบเช็กระยะในข้อมูลรถ ระบบจะเตือนล่วงหน้า 30 วัน และเตือนเมื่อใกล้ถึงระยะเช็กรถ",
  });
  add(c.has("/weekly"), {
    id: "weekly",
    target: link("/weekly"),
    title: "สรุปประจำสัปดาห์",
    body: "ระบบสรุปภาพรวมให้อัตโนมัติทุกสัปดาห์ กดพิมพ์ได้ พร้อมรายละเอียดที่มาที่ไปของทุกตัวเลข",
  });

  return [
    {
      id: "welcome",
      title: `ยินดีต้อนรับ คุณ${c.name}`,
      body: `ทัวร์สั้น ๆ ประมาณ 1 นาที จะพาดูจุดสำคัญของระบบ ${c.brand} ที่คุณใช้บ่อย กด “ถัดไป” เพื่อเริ่ม หรือกด “ข้าม” ถ้าเคยใช้แล้ว`,
    },
    {
      id: "nav",
      target: ['aside[aria-label="เมนูหลัก"] nav', '[aria-label="เปิดเมนู"]'],
      title: "เมนูหลัก",
      body: "เมนูอยู่ที่แถบด้านซ้าย แบ่งเป็น 4 กลุ่ม: งาน (สิ่งที่รอคุณ) · ทรัพย์สิน (อุปกรณ์ วัสดุ รถ) · เอกสาร (ใบเบิก งานซ่อม จัดซื้อ ตรวจนับ เบิกรถ) · รายงานและระบบ คุณจะเห็นเฉพาะเมนูที่มีสิทธิ์ใช้ บนมือถือให้กดปุ่ม ☰ มุมซ้ายบน",
    },
    {
      id: "my-work",
      target: link("/my-work"),
      title: "งานของฉัน",
      body: "หน้าแรกหลังเข้าสู่ระบบ รวมทุกอย่างที่รอคุณจากทุกเมนู เรียงตามความด่วน กดปุ่มในบรรทัดเพื่อทำได้เลย ส่วน “ที่ฉันขอไว้” ใช้ติดตามใบที่คุณส่งไป",
    },
    {
      id: "search",
      target: ['form[role="search"]', 'a[aria-label="ค้นหา"]'],
      title: "ค้นหา",
      body: "ค้นรหัสอุปกรณ์ ชื่อวัสดุ หรือเลขที่เอกสารได้จากทุกหน้า และพิมพ์คำสั่งได้ เช่น “เบิก ถุงมือ 2 โหล” — บนคอมพิวเตอร์กด Ctrl+K หรือ / เพื่อเปิดได้ทันที",
    },
    {
      id: "create",
      target: ['button[title^="สร้างเอกสาร"]'],
      title: "ปุ่ม + สร้าง",
      body: "สร้างใบเบิก แจ้งซ่อม เบิกรถ หรือเอกสารอื่นได้จากทุกหน้า หรือกด Alt+N บนคีย์บอร์ด แล้วกดตัวอักษรที่กำกับไว้ เช่น R = ใบเบิก",
    },
    {
      id: "guide",
      target: ['[aria-label="วิธีใช้หน้านี้"]'],
      title: "วิธีใช้หน้านี้",
      body: "ไม่แน่ใจว่าหน้านี้ใช้อย่างไร กด “วิธีใช้” จะเปิดคู่มือเฉพาะหน้าที่กำลังดูอยู่ และกด “ฟังเสียงอ่าน” ให้ระบบอ่านขั้นตอนให้ฟังได้",
    },
    {
      id: "bell",
      target: ['header a[href="/notifications"]'],
      title: "การแจ้งเตือน",
      body: "งานที่รอคุณ เช่น ใบเบิกรออนุมัติ หรืออุปกรณ์ถึงกำหนดคืน จะแจ้งที่กระดิ่งนี้ ตัวเลขสีส้มคือรายการที่ยังไม่ได้อ่าน",
    },
    ...role,
    ...(c.has("/backdate")
      ? [
          {
            id: "backdate",
            target: link("/backdate"),
            title: "ลงข้อมูลย้อนหลัง",
            body: "กรอกเอกสารย้อนหลังจากใบกระดาษ เลือกประเภทที่ต้องการได้จากเมนูนี้ รายการที่ลงย้อนหลังจะมีป้ายสีเหลือง “ย้อนหลัง” กำกับไว้",
          },
        ]
      : []),
    {
      id: "profile",
      target: ['[aria-label="เมนูผู้ใช้"]'],
      title: "เมนูผู้ใช้",
      body: "เปลี่ยนรหัสผ่าน เปิดคู่มือการใช้งานฉบับเต็ม และกด “ดูทัวร์แนะนำอีกครั้ง” ได้จากเมนูนี้",
    },
    {
      id: "version",
      target: ['a[href="/changelog"]'],
      title: "มีอะไรใหม่",
      body: "เลขเวอร์ชันอยู่ตรงนี้ กดเพื่อดูประวัติการอัปเดตว่าแต่ละครั้งเพิ่มหรือแก้อะไร เมื่อระบบอัปเดต เลขนี้จะเปลี่ยน",
    },
    {
      id: "done",
      title: "พร้อมใช้งานแล้ว",
      body: "ศึกษาขั้นตอนอื่นเพิ่มเติมได้ที่เมนู “คู่มือการใช้งาน” ซึ่งพิมพ์หรือดาวน์โหลดเป็น PDF ได้",
    },
  ];
}

const visible = (el: Element) => {
  const r = el.getBoundingClientRect();
  return (
    r.width > 0 &&
    r.height > 0 &&
    r.right > 0 &&
    r.left < window.innerWidth &&
    r.bottom > 0 &&
    r.top < window.innerHeight
  );
};

function findTarget(step: Step): HTMLElement | null {
  for (const q of step.target ?? []) {
    const el = [...document.querySelectorAll<HTMLElement>(q)].find(
      (e) => e.getClientRects().length,
    );
    if (!el) continue;
    el.scrollIntoView({ block: "nearest" });
    if (visible(el)) return el;
  }
  return null;
}

const PAD = 6;
const CARD_W = 360;

/** Where the card goes: beside a sidebar item, else below the target, else above; always inside the screen. */
function cardPos(r: DOMRect | null, cardH: number) {
  const vw = window.innerWidth;
  const vh = window.innerHeight;
  const w = Math.min(CARD_W, vw - 32);
  if (!r) return { left: (vw - w) / 2, top: Math.max(16, (vh - cardH) / 2), w };
  const clampX = (x: number) => Math.max(16, Math.min(x, vw - w - 16));
  const clampY = (y: number) => Math.max(16, Math.min(y, vh - cardH - 16));
  const gap = 14;
  if (r.right + gap + w + 16 <= vw && r.left < 300)
    return {
      left: r.right + PAD + gap,
      top: clampY(r.top + r.height / 2 - cardH / 2),
      w,
    };
  if (r.bottom + PAD + gap + cardH + 16 <= vh)
    return {
      left: clampX(r.left + r.width / 2 - w / 2),
      top: r.bottom + PAD + gap,
      w,
    };
  if (r.top - PAD - gap - cardH >= 16)
    return {
      left: clampX(r.left + r.width / 2 - w / 2),
      top: r.top - PAD - gap - cardH,
      w,
    };
  return { left: (vw - w) / 2, top: clampY(vh - cardH - 24), w };
}

export function OnboardingTour({
  pending,
  name,
  brand,
  permissions,
  navHrefs,
}: {
  pending: boolean;
  name: string;
  brand: string;
  permissions: string[];
  navHrefs: string[];
}) {
  const router = useRouter();
  const [steps, setSteps] = useState<Step[] | null>(null);
  const [i, setI] = useState(0);
  const [rect, setRect] = useState<DOMRect | null>(null);
  const [cardH, setCardH] = useState(260);
  const [voice, setVoice] = useState(false);
  const [noVoice, setNoVoice] = useState(false);
  const [canSpeak, setCanSpeak] = useState(false);
  const card = useRef<HTMLDivElement>(null);
  const primary = useRef<HTMLButtonElement>(null);
  const saved = useRef(!pending);

  const start = useCallback(() => {
    const perms = new Set(permissions);
    const hrefs = new Set(navHrefs);
    setSteps(
      stepsFor({
        name,
        brand,
        can: (p) => perms.has(p),
        has: (h) => hrefs.has(h),
      }),
    );
    setI(0);
  }, [name, brand, permissions, navHrefs]);

  // First visit: start once the page has settled. Later: only on request.
  useEffect(() => {
    setCanSpeak(typeof window !== "undefined" && "speechSynthesis" in window);
    const onStart = () => start();
    window.addEventListener(TOUR_EVENT, onStart);
    // v1.47: after the launch intro, if one is playing.
    let t: ReturnType<typeof setTimeout> | undefined;
    const stop = pending ? afterLaunch(() => (t = setTimeout(start, 700))) : () => {};
    return () => {
      window.removeEventListener(TOUR_EVENT, onStart);
      stop();
      if (t) clearTimeout(t);
    };
  }, [pending, start]);

  const step = steps?.[i];

  const close = useCallback(() => {
    stopReading();
    setSteps(null);
    setRect(null);
    if (!saved.current) {
      saved.current = true;
      apiFetch("/api/auth/tour", { body: {} }).catch(() => {
        saved.current = false; // try again next time it closes
      });
    }
  }, []);

  // Light up the current step's element and follow it on scroll / resize.
  useLayoutEffect(() => {
    if (!step) return;
    const el = findTarget(step);
    const update = () =>
      setRect(el && visible(el) ? el.getBoundingClientRect() : null);
    update();
    window.addEventListener("resize", update);
    window.addEventListener("scroll", update, true);
    return () => {
      window.removeEventListener("resize", update);
      window.removeEventListener("scroll", update, true);
    };
  }, [step]);

  useLayoutEffect(() => {
    if (card.current) setCardH(card.current.offsetHeight);
  }, [step, rect, noVoice]);

  useEffect(() => {
    if (!step) return;
    primary.current?.focus({ preventScroll: true });
    if (voice) setNoVoice(!speakText(`${step.title}. ${step.body}`));
  }, [step, voice]);

  useEffect(() => {
    if (!steps) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") close();
      else if (e.key === "ArrowRight")
        setI((n) => Math.min(n + 1, steps.length - 1));
      else if (e.key === "ArrowLeft") setI((n) => Math.max(n - 1, 0));
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [steps, close]);

  if (!steps || !step) return null;
  const last = i === steps.length - 1;
  const pos = cardPos(rect, cardH);
  const next = () => (last ? close() : setI(i + 1));
  const hole = rect && {
    x: rect.left - PAD,
    y: rect.top - PAD,
    w: rect.width + PAD * 2,
    h: rect.height + PAD * 2,
  };

  return (
    <div
      className="no-print fixed inset-0 z-[70]"
      role="dialog"
      aria-modal="true"
      aria-labelledby="tour-title"
      aria-describedby="tour-body"
    >
      {/* Clicks outside the card are swallowed so nothing behind changes during the tour. */}
      <div className="absolute inset-0" aria-hidden="true" />
      {/* Dimmed screen with a rounded hole over the lit element (SVG mask: renders the same in every browser). */}
      <svg
        className="pointer-events-none absolute inset-0 h-full w-full"
        aria-hidden="true"
      >
        <defs>
          <mask id="tour-hole">
            <rect width="100%" height="100%" fill="white" />
            {hole && (
              <rect
                x={hole.x}
                y={hole.y}
                width={hole.w}
                height={hole.h}
                rx="12"
                fill="black"
              />
            )}
          </mask>
        </defs>
        <rect
          width="100%"
          height="100%"
          fill="rgb(15 23 42 / 0.6)"
          mask="url(#tour-hole)"
        />
      </svg>
      {hole && (
        <div
          className="tour-ring pointer-events-none absolute rounded-xl"
          style={{ left: hole.x, top: hole.y, width: hole.w, height: hole.h }}
          aria-hidden="true"
        />
      )}
      <div
        ref={card}
        key={step.id}
        className="animate-pop absolute rounded-xl border border-line bg-panel p-5 text-fg shadow-pop"
        style={{ left: pos.left, top: pos.top, width: pos.w }}
      >
        <div className="mb-3 flex items-center justify-between gap-3">
          <span className="rounded-full bg-brand-soft px-2.5 py-0.5 text-[11.5px] font-semibold text-brand">
            {i + 1} / {steps.length}
          </span>
          <div className="flex items-center gap-1">
            {canSpeak && (
              <button
                type="button"
                onClick={() => {
                  if (voice) stopReading();
                  setNoVoice(false);
                  setVoice(!voice);
                }}
                className={`flex h-8 items-center gap-1.5 rounded-md px-2 text-[12.5px] font-medium transition-colors ${voice ? "bg-brand text-white" : "text-muted hover:bg-surface-2 hover:text-brand"}`}
                aria-pressed={voice}
                title={voice ? "ปิดเสียงอ่าน" : "อ่านให้ฟังทุกขั้น"}
              >
                <Icon name={voice ? "volume" : "volumeOff"} size={15} />
                {voice ? "กำลังอ่าน" : "ฟังเสียงอ่าน"}
              </button>
            )}
            <button
              type="button"
              onClick={close}
              className="flex h-8 w-8 items-center justify-center rounded-md text-muted hover:bg-surface-2 hover:text-fg"
              aria-label="ปิดทัวร์แนะนำ"
              title="ปิด"
            >
              <Icon name="close" size={16} />
            </button>
          </div>
        </div>
        <h2 id="tour-title" className="text-[17px] font-bold leading-snug">
          {step.title}
        </h2>
        <p
          id="tour-body"
          className="mt-1.5 text-[14px] leading-relaxed text-fg/80"
        >
          {step.body}
        </p>
        {voice && noVoice && (
          <p className="mt-2 text-[12px] text-warning">
            เครื่องนี้ยังไม่มีเสียงภาษาไทย ดูวิธีเพิ่มเสียงได้ในคู่มือการใช้งาน
          </p>
        )}
        <div className="mt-4 flex gap-1" aria-hidden="true">
          {steps.map((s, n) => (
            <span
              key={s.id}
              className={`h-1.5 flex-1 rounded-full transition-colors ${n <= i ? "bg-brand" : "bg-line"}`}
            />
          ))}
        </div>
        <div className="mt-4 flex items-center justify-between gap-2">
          {last ? (
            <button
              type="button"
              onClick={() => {
                close();
                router.push("/settings/manual");
              }}
              className="text-[13px] font-medium text-brand hover:underline"
            >
              เปิดคู่มือการใช้งาน
            </button>
          ) : (
            <button
              type="button"
              onClick={close}
              className="text-[13px] font-medium text-muted hover:text-fg"
            >
              ข้าม
            </button>
          )}
          <div className="flex gap-2">
            {i > 0 && (
              <button
                type="button"
                onClick={() => setI(i - 1)}
                className={buttonClass("secondary", "sm", "h-9")}
              >
                ย้อนกลับ
              </button>
            )}
            <button
              ref={primary}
              type="button"
              onClick={next}
              className={buttonClass("primary", "sm", "h-9 px-4")}
            >
              {i === 0 ? "เริ่มทัวร์" : last ? "เริ่มใช้งาน" : "ถัดไป"}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}

/** "ดูทัวร์แนะนำ" on the manual page. */
export function TourReplayButton() {
  return (
    <button
      type="button"
      onClick={startTour}
      className={buttonClass("secondary", "sm", "h-9")}
    >
      <Icon name="info" size={15} /> ดูทัวร์แนะนำ
    </button>
  );
}
