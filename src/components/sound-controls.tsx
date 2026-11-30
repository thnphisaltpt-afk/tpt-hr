"use client";

import { useEffect, useState } from "react";
import { Button } from "@/components/ui/button";
import { Icon } from "@/components/ui/icon";
import { getSoundSettings, onSoundSettingsChange, playUISound, setSoundSettings, type SoundSettings, type UISound } from "@/lib/ui-sound";

function useSoundSettings() {
  const [s, setS] = useState<SoundSettings>({ enabled: false, volume: 0.35 });
  useEffect(() => {
    setS(getSoundSettings());
    return onSoundSettingsChange(setS);
  }, []);
  return s;
}

/** Header speaker button: one click turns UI sounds on or off for this browser. */
export function SoundToggle() {
  const { enabled } = useSoundSettings();
  return (
    <button
      type="button"
      data-sound="none"
      onClick={() => {
        const next = setSoundSettings({ enabled: !enabled });
        if (next.enabled) playUISound("toggle");
      }}
      className={
        enabled
          ? "group flex h-9 w-9 items-center justify-center rounded-md bg-brand-soft text-brand transition-colors hover:bg-brand-tint"
          : "group flex h-9 w-9 items-center justify-center rounded-md text-muted transition-colors hover:bg-surface-2 hover:text-brand"
      }
      aria-pressed={enabled}
      aria-label={enabled ? "ปิดเสียงตอบสนอง" : "เปิดเสียงตอบสนอง"}
      title={enabled ? "เสียงตอบสนอง: เปิด (กดเพื่อปิด)" : "เสียงตอบสนอง: ปิด (กดเพื่อเปิด)"}
    >
      <Icon name={enabled ? "volume" : "volumeOff"} size={19} />
    </button>
  );
}

/**
 * Chime once when the unread count goes up compared with what this browser saw last; a reload or the first
 * visit never chimes.
 */
export function NotificationChime({ unread }: { unread: number }) {
  useEffect(() => {
    try {
      const prev = localStorage.getItem("em-last-unread");
      if (prev != null && unread > Number(prev)) playUISound("notify");
      localStorage.setItem("em-last-unread", String(unread));
    } catch {}
  }, [unread]);
  return null;
}

const SAMPLES: { type: UISound; label: string }[] = [
  { type: "click", label: "คลิก" },
  { type: "success", label: "สำเร็จ" },
  { type: "delete", label: "ลบ" },
  { type: "notify", label: "แจ้งเตือน" },
  { type: "toggle", label: "สวิตช์" },
  { type: "error", label: "ผิดพลาด" },
];

/** Profile section body: on/off, volume and a preview of each sound. */
export function SoundSettingsPanel() {
  const s = useSoundSettings();
  return (
    <div>
      <p className="text-sm text-muted">เสียงสั้น ๆ เมื่อกดปุ่ม บันทึกสำเร็จ ลบข้อมูล หรือมีการแจ้งเตือนใหม่ (ตั้งค่าแยกตามเครื่องและเบราว์เซอร์)</p>
      <div className="mt-4 space-y-4">
        <label className="flex cursor-pointer items-center gap-3">
          <input
            type="checkbox"
            data-sound="none"
            checked={s.enabled}
            onChange={(e) => {
              const next = setSoundSettings({ enabled: e.target.checked });
              if (next.enabled) playUISound("toggle");
            }}
            className="h-4 w-4 accent-[rgb(var(--brand))]"
          />
          <span className="text-sm font-medium">{s.enabled ? "เปิดเสียง" : "ปิดเสียง"}</span>
        </label>
        <label className="block max-w-sm">
          <span className="mb-1.5 flex justify-between text-[13px] font-semibold">
            ความดัง <span className="font-normal text-muted">{Math.round(s.volume * 100)}%</span>
          </span>
          <input
            type="range"
            min={0}
            max={100}
            step={5}
            value={Math.round(s.volume * 100)}
            disabled={!s.enabled}
            onChange={(e) => setSoundSettings({ volume: Number(e.target.value) / 100 })}
            onPointerUp={() => playUISound("click")}
            className="w-full accent-[rgb(var(--brand))] disabled:opacity-50"
          />
        </label>
        <div className="flex flex-wrap gap-2" data-sound="none">
          {SAMPLES.map((x) => (
            <Button key={x.type} size="sm" variant="secondary" disabled={!s.enabled} onClick={() => playUISound(x.type, { force: true })}>
              <Icon name="volume" size={14} /> {x.label}
            </Button>
          ))}
        </div>
      </div>
    </div>
  );
}
