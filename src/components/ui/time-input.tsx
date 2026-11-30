"use client";

import { cn } from "./cn";

/** "830" / "0830" / "8.30" / "8:3" → "08:30"; anything else is left as typed (the server rejects it with a message). */
export function normalizeTime(v: string) {
  const s = v.trim().replace(/[.,;h น]/g, ":");
  const m = s.match(/^(\d{1,2}):?(\d{2})$/) ?? s.match(/^(\d{1,2}):(\d)$/);
  if (!m) return v.trim();
  const h = Number(m[1]);
  const min = Number(m[2].padEnd(2, "0"));
  return h < 24 && min < 60 ? `${String(h).padStart(2, "0")}:${String(min).padStart(2, "0")}` : v.trim();
}

/**
 * 24-hour time field (the company always writes 08:00, 17:00). A plain text box, so phones and PCs set to a 12-hour
 * clock never show AM/PM; "0830" or "8.30" becomes 08:30 when the field is left.
 */
export function TimeInput({ value, onChange, className, placeholder = "08:00", id, ...rest }: { value: string; onChange: (v: string) => void; className?: string; placeholder?: string; id?: string; "aria-label"?: string }) {
  return (
    <input
      id={id}
      type="text"
      inputMode="numeric"
      autoComplete="off"
      maxLength={5}
      placeholder={placeholder}
      value={value}
      onChange={(e) => onChange(e.target.value)}
      onBlur={(e) => onChange(normalizeTime(e.target.value))}
      className={cn("input font-mono tabular-nums", className)}
      {...rest}
    />
  );
}
