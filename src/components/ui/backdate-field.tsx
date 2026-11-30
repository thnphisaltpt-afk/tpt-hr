"use client";

import { useEffect, useState } from "react";
import { dateTimeInput } from "@/lib/format";
import { BackdatedBadge } from "./backdated-badge";

/** "When did this really happen?" for documents keyed in after the fact. Blank = now; never later than now. */
export function BackdateField({
  id,
  label,
  value,
  onChange,
  hint = "เว้นว่าง = ตอนนี้ · ลงย้อนหลังได้ แต่ห้ามเป็นวันในอนาคต",
}: {
  id: string;
  label: string;
  value: string;
  onChange: (v: string) => void;
  hint?: string;
}) {
  // The upper limit is set after mount so the server and browser render the same markup.
  const [max, setMax] = useState<string>();
  useEffect(() => setMax(dateTimeInput(new Date())), []);
  const past = !!value && new Date(value).getTime() < Date.now() - 30 * 60_000;
  return (
    <div data-backdate>
      <label htmlFor={id} className="mb-1 block text-sm font-medium">
        {label}
      </label>
      <div className="flex flex-wrap items-center gap-2">
        <input id={id} type="datetime-local" className="input w-auto" value={value} max={max} onChange={(e) => onChange(e.target.value)} />
        {past && <BackdatedBadge />}
        {value && (
          <button type="button" className="text-xs text-muted underline hover:text-fg" onClick={() => onChange("")}>
            ใช้เวลาตอนนี้
          </button>
        )}
      </div>
      {past ? (
        <p className="mt-1 text-xs font-medium text-warning">
          ลงย้อนหลัง {Math.max(1, Math.round((Date.now() - new Date(value).getTime()) / 86_400_000))} วัน — รายการนี้จะมีเครื่องหมาย “ลงย้อนหลัง” และชื่อผู้บันทึกในประวัติ ตรวจวันเวลาให้ตรงกับเอกสารจริง
        </p>
      ) : (
        <p className="mt-1 text-xs text-muted">{hint}</p>
      )}
    </div>
  );
}

/** datetime-local value (browser time) → ISO for the API; blank stays undefined so the server uses "now". */
export const backdateIso = (v: string) => (v ? new Date(v).toISOString() : undefined);
