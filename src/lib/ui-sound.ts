"use client";

/**
 * UI sound effects, synthesised with the Web Audio API (no audio files, no network). Off by default; the
 * on/off switch and volume live in this browser's localStorage. Every failure is swallowed: sound is decoration
 * and must never break a page.
 */
export type UISound = "click" | "success" | "delete" | "notify" | "toggle" | "error";

const KEY = "em-sound";
const EVENT = "em-sound-change";
export interface SoundSettings {
  enabled: boolean;
  volume: number; // 0..1
}
const DEFAULTS: SoundSettings = { enabled: false, volume: 0.35 };

export function getSoundSettings(): SoundSettings {
  try {
    const raw = localStorage.getItem(KEY);
    if (!raw) return DEFAULTS;
    const v = JSON.parse(raw) as Partial<SoundSettings>;
    return { enabled: v.enabled === true, volume: typeof v.volume === "number" ? Math.min(1, Math.max(0, v.volume)) : DEFAULTS.volume };
  } catch {
    return DEFAULTS;
  }
}

export function setSoundSettings(next: Partial<SoundSettings>) {
  const merged = { ...getSoundSettings(), ...next };
  try {
    localStorage.setItem(KEY, JSON.stringify(merged));
  } catch {}
  if (typeof window !== "undefined") window.dispatchEvent(new CustomEvent(EVENT, { detail: merged }));
  return merged;
}

export function onSoundSettingsChange(fn: (s: SoundSettings) => void) {
  const h = (e: Event) => fn((e as CustomEvent<SoundSettings>).detail);
  window.addEventListener(EVENT, h);
  return () => window.removeEventListener(EVENT, h);
}

let ctx: AudioContext | null = null;
let master: GainNode | null = null;
const lastPlayed: Partial<Record<UISound, number>> = {};
// Minimum gap per sound so rapid clicks or double events never stack up.
const MIN_GAP: Record<UISound, number> = { click: 70, toggle: 90, success: 400, delete: 400, notify: 1500, error: 600 };

function audio() {
  if (typeof window === "undefined") return null;
  const AC = window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
  if (!AC) return null;
  if (!ctx) {
    ctx = new AC();
    master = ctx.createGain();
    // Gentle low-pass so nothing sounds shrill.
    const lp = ctx.createBiquadFilter();
    lp.type = "lowpass";
    lp.frequency.value = 4200;
    master.connect(lp).connect(ctx.destination);
  }
  if (ctx.state === "suspended") void ctx.resume().catch(() => {});
  return ctx;
}

/** One soft enveloped tone: quick attack, exponential release (no clicks, no ringing). */
function tone(ac: AudioContext, at: number, freq: number, dur: number, peak: number, type: OscillatorType = "sine", glideTo?: number) {
  const osc = ac.createOscillator();
  const g = ac.createGain();
  osc.type = type;
  osc.frequency.setValueAtTime(freq, at);
  if (glideTo) osc.frequency.exponentialRampToValueAtTime(glideTo, at + dur);
  g.gain.setValueAtTime(0.0001, at);
  g.gain.exponentialRampToValueAtTime(peak, at + 0.006);
  g.gain.exponentialRampToValueAtTime(0.0001, at + dur);
  osc.connect(g).connect(master!);
  osc.start(at);
  osc.stop(at + dur + 0.02);
}

/** Play a UI sound if the user turned sounds on. Safe to call anywhere; never throws. */
export function playUISound(type: UISound, opts: { force?: boolean } = {}) {
  try {
    const s = getSoundSettings();
    if (!s.enabled && !opts.force) return;
    const now = performance.now();
    if (now - (lastPlayed[type] ?? 0) < MIN_GAP[type]) return;
    lastPlayed[type] = now;
    const ac = audio();
    if (!ac || !master) return;
    master.gain.value = s.volume * 0.6;
    const t = ac.currentTime + 0.005;
    switch (type) {
      case "click": // short, soft "tick"
        tone(ac, t, 1500, 0.035, 0.22, "triangle", 900);
        break;
      case "toggle":
        tone(ac, t, 880, 0.05, 0.2, "triangle");
        tone(ac, t + 0.045, 1320, 0.05, 0.16, "triangle");
        break;
      case "success": // two rising notes (E5 → A5)
        tone(ac, t, 659, 0.12, 0.25);
        tone(ac, t + 0.09, 880, 0.18, 0.25);
        break;
      case "delete": // low, falling, confirmed
        tone(ac, t, 330, 0.16, 0.28, "triangle", 196);
        break;
      case "notify": // gentle chime
        tone(ac, t, 784, 0.22, 0.2);
        tone(ac, t + 0.12, 1047, 0.3, 0.18);
        break;
      case "error": // two low notes
        tone(ac, t, 247, 0.12, 0.26, "triangle");
        tone(ac, t + 0.13, 196, 0.18, 0.26, "triangle");
        break;
    }
  } catch {
    /* sound is optional */
  }
}
