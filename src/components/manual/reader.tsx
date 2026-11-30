"use client";

import { useEffect, useRef, useState, useSyncExternalStore } from "react";

/**
 * Read-aloud for the manual with the browser's own speech (Web Speech API): no audio files, and it always reads the
 * current text. One reader for the whole page: a chapter or topic is queued line by line, the line being read is
 * highlighted and scrolled into view, and a small player bar offers pause / resume / stop and speed.
 * The voice comes from the viewer's device; when it has no Thai voice the bar says how to add one.
 */

/** What is read, in document order: chapter intro text, topic titles, numbered steps, lists and note boxes. */
const READ_SELECTOR = ".man-p, .man-ul > li, .man-h3-text, .man-step-text, .man-note-title, .man-note > p:not(.man-note-title), .man-note li";

interface ReaderState {
  playing: boolean;
  paused: boolean;
  label: string;
  rate: number;
  /** null until voices are known; false when the device has no Thai voice. */
  thai: boolean | null;
  root: HTMLElement | null;
  /** Set when the device could not speak (shown in the bar instead of racing through the lines). */
  error: string | null;
}

let state: ReaderState = { playing: false, paused: false, label: "", rate: 1, thai: null, root: null, error: null };
const listeners = new Set<() => void>();
const set = (patch: Partial<ReaderState>) => {
  state = { ...state, ...patch };
  listeners.forEach((l) => l());
};
const subscribe = (l: () => void) => {
  listeners.add(l);
  return () => listeners.delete(l);
};
const SERVER_STATE = state;
export const useReader = () => useSyncExternalStore(subscribe, () => state, () => SERVER_STATE);

let queue: HTMLElement[] = [];
let index = 0;
let token = 0;
let current: HTMLElement | null = null;

function thaiVoice(): SpeechSynthesisVoice | null {
  const voices = window.speechSynthesis.getVoices().filter((v) => v.lang.toLowerCase().replace("_", "-").startsWith("th"));
  // Natural (online) voices sound much smoother when the browser offers them (e.g. Edge: Premwadee / Niwat).
  return voices.find((v) => /natural|online|premwadee|niwat/i.test(v.name)) ?? voices[0] ?? null;
}

const LETTER: Record<string, string> = {
  A: "เอ", B: "บี", C: "ซี", D: "ดี", E: "อี", F: "เอฟ", G: "จี", H: "เอช", I: "ไอ", J: "เจ", K: "เค", L: "แอล", M: "เอ็ม",
  N: "เอ็น", O: "โอ", P: "พี", Q: "คิว", R: "อาร์", S: "เอส", T: "ที", U: "ยู", V: "วี", W: "ดับเบิลยู", X: "เอ็กซ์", Y: "วาย", Z: "แซด",
};
const spell = (s: string) => s.split("").map((c) => LETTER[c] ?? c).join(" ");

/** Make the written text speakable: document codes letter by letter, arrows and symbols as words, no emoji. */
export function speakable(text: string) {
  return text
    .replace(/\b([A-Z]{2,4})-(\d{4})-(\d{3,4})\b/g, (_, p: string, y: string, n: string) => `${spell(p)} ${y} ${Number(n)}`)
    .replace(/\b(REQ|RET|PO|GR|REP|STK|STX|VT|JOB|EQ|MAT|BOR|PDF|CSV|USB|IP|QR|OT)\b/g, (m) => spell(m))
    .replace(/\s*→\s*/g, " แล้วไปที่ ")
    .replace(/\s*[·•]\s*/g, ", ")
    .replace(/\s*\/\s*/g, " หรือ ")
    .replace(/[“”"]/g, "")
    .replace(/[\u{1F300}-\u{1FAFF}\u{2600}-\u{27BF}\u{FE0F}]/gu, "")
    .replace(/\s+/g, " ")
    .trim();
}

function unmark() {
  current?.classList.remove("man-reading");
  current = null;
}

function next(my: number) {
  if (my !== token) return;
  unmark();
  if (index >= queue.length) {
    stopReading();
    return;
  }
  const el = queue[index++];
  const text = speakable(`${el.dataset.prefix ?? ""} ${el.innerText}`);
  if (!text) return next(my);
  current = el;
  el.classList.add("man-reading");
  el.scrollIntoView({ block: "center", behavior: "smooth" });
  const u = new SpeechSynthesisUtterance(text);
  const voice = thaiVoice();
  if (voice) u.voice = voice;
  u.lang = voice?.lang ?? "th-TH";
  u.rate = state.rate;
  u.onend = () => next(my);
  u.onerror = (e) => {
    if (my !== token || e.error === "interrupted" || e.error === "canceled") return;
    // The device refused to speak (no audio output, voice failed): stop and say so rather than skipping every line.
    const label = state.label;
    stopReading();
    set({ playing: true, label, error: e.error });
  };
  window.speechSynthesis.speak(u);
}

/** Read every line under `root` (a chapter or one topic), starting from the first. */
export function readFrom(root: HTMLElement, label: string) {
  stopReading();
  if (!thaiVoice()) {
    set({ thai: false, playing: true, paused: false, label, root, error: null });
    return;
  }
  queue = [...root.querySelectorAll<HTMLElement>(READ_SELECTOR)];
  index = 0;
  const my = ++token;
  set({ playing: true, paused: false, label, root, thai: true, error: null });
  next(my);
}

export function stopReading() {
  token++;
  queue = [];
  if (typeof window !== "undefined" && "speechSynthesis" in window) window.speechSynthesis.cancel();
  unmark();
  set({ playing: false, paused: false, label: "", root: null, error: null });
}

function togglePause() {
  const s = window.speechSynthesis;
  if (state.paused) {
    s.resume();
    set({ paused: false });
  } else {
    s.pause();
    set({ paused: true });
  }
}

/** True once mounted in a browser that can speak (the buttons are not rendered on the server or without speech). */
function useCanSpeak() {
  const [ok, setOk] = useState(false);
  useEffect(() => {
    if (!("speechSynthesis" in window)) return;
    setOk(true);
    const check = () => set({ thai: !!thaiVoice() });
    check();
    window.speechSynthesis.addEventListener("voiceschanged", check);
    return () => window.speechSynthesis.removeEventListener("voiceschanged", check);
  }, []);
  return ok;
}

const PlayIcon = () => (
  <svg width="12" height="12" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
    <path d="M7 4.5v15l13-7.5z" />
  </svg>
);
const StopIcon = () => (
  <svg width="11" height="11" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
    <rect x="5" y="5" width="14" height="14" rx="2" />
  </svg>
);

/** ▶ button: reads the closest topic (data-topic) or the whole chapter. */
export function ReadButton({ scope, label, text }: { scope: "chapter" | "topic"; label: string; text?: string }) {
  const can = useCanSpeak();
  const r = useReader();
  const ref = useRef<HTMLButtonElement>(null);
  if (!can) return null;
  const rootOf = (el: HTMLElement | null) => el?.closest<HTMLElement>(scope === "topic" ? "[data-topic]" : "section.man-chapter") ?? null;
  const active = r.playing && !!r.root && r.root === rootOf(ref.current);
  return (
    <button
      ref={ref}
      type="button"
      className={`man-read-btn${active ? " is-active" : ""}${scope === "chapter" ? " is-chapter" : ""}`}
      onClick={(e) => {
        if (active) return stopReading();
        const root = rootOf(e.currentTarget);
        if (root) readFrom(root, label);
      }}
      aria-label={active ? `หยุดอ่าน ${label}` : `ฟังเสียงอ่าน ${label}`}
      title={active ? "หยุดอ่าน" : "ฟังเสียงอ่าน"}
    >
      {active ? <StopIcon /> : <PlayIcon />}
      {text && <span>{active ? "หยุด" : text}</span>}
    </button>
  );
}

const RATES = [
  { v: 0.8, l: "ช้า" },
  { v: 1, l: "ปกติ" },
  { v: 1.25, l: "เร็ว" },
];

/** Player bar, stuck to the bottom of the manual while something is being read. Stops reading when it unmounts. */
export function ReaderBar() {
  const r = useReader();
  useEffect(() => () => stopReading(), []);
  if (!r.playing) return null;
  return (
    <div className="man-reader-bar" role="region" aria-label="เครื่องเล่นเสียงอ่าน">
      {r.error ? (
        <>
          <p className="man-reader-warn">เล่นเสียงไม่สำเร็จในเครื่องนี้ ({r.error}) — ตรวจว่าเปิดลำโพงและเสียงของเครื่องอยู่ แล้วลองกดใหม่</p>
          <button type="button" className="man-reader-ctl" onClick={stopReading}>
            ปิด
          </button>
        </>
      ) : r.thai === false ? (
        <>
          <p className="man-reader-warn">
            เครื่องนี้ยังไม่มีเสียงภาษาไทย — เพิ่มได้ที่ Windows: Settings → Time &amp; language → Speech → Add voices → ไทย (หรือเปิดด้วย Microsoft Edge / มือถือ)
          </p>
          <button type="button" className="man-reader-ctl" onClick={stopReading}>
            ปิด
          </button>
        </>
      ) : (
        <>
          <span className="man-reader-dot" aria-hidden="true" />
          <p className="man-reader-label">
            {r.paused ? "หยุดชั่วคราว" : "กำลังอ่าน"}: <b>{r.label}</b>
          </p>
          <button type="button" className="man-reader-ctl" onClick={togglePause}>
            {r.paused ? "อ่านต่อ" : "หยุดชั่วคราว"}
          </button>
          <button type="button" className="man-reader-ctl" onClick={stopReading}>
            หยุด
          </button>
          <span className="man-reader-rates" role="group" aria-label="ความเร็ว">
            {RATES.map((x) => (
              <button key={x.v} type="button" aria-pressed={r.rate === x.v} className={r.rate === x.v ? "is-on" : ""} onClick={() => set({ rate: x.v })}>
                {x.l}
              </button>
            ))}
          </span>
        </>
      )}
    </div>
  );
}

/** Speak one short text (the first-run tour). Returns false when the device has no Thai voice or cannot speak. */
export function speakText(text: string, onEnd?: () => void): boolean {
  if (typeof window === "undefined" || !("speechSynthesis" in window)) return false;
  stopReading();
  const voice = thaiVoice();
  if (!voice) return false;
  const u = new SpeechSynthesisUtterance(speakable(text));
  u.voice = voice;
  u.lang = voice.lang;
  u.rate = state.rate;
  u.onend = () => onEnd?.();
  window.speechSynthesis.speak(u);
  return true;
}
