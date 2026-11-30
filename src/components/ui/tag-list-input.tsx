"use client";

import { useState } from "react";
import { Icon } from "./icon";

/**
 * A short list of free-text values (e.g. several delivery note / tax invoice numbers):
 * type and press Enter or "เพิ่ม"; each value shows as a chip with ×. Duplicates and blanks are ignored.
 */
export function TagListInput({
  id,
  values,
  onChange,
  placeholder,
  max = 20,
}: {
  id: string;
  values: string[];
  onChange: (values: string[]) => void;
  placeholder?: string;
  max?: number;
}) {
  const [draft, setDraft] = useState("");
  const add = () => {
    const v = draft.trim();
    if (v && !values.includes(v) && values.length < max) onChange([...values, v]);
    setDraft("");
  };
  return (
    <div>
      <div className="flex gap-2">
        <input
          id={id}
          className="input"
          value={draft}
          placeholder={placeholder}
          maxLength={100}
          onChange={(e) => setDraft(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter") {
              e.preventDefault(); // keep the surrounding dialog/form from submitting
              add();
            }
          }}
          onBlur={add}
        />
        <button type="button" onClick={add} className="shrink-0 rounded-md border border-line bg-panel px-3 text-sm hover:bg-surface">
          + เพิ่ม
        </button>
      </div>
      {values.length > 0 && (
        <ul className="mt-2 flex flex-wrap gap-1.5">
          {values.map((v) => (
            <li key={v} className="inline-flex items-center gap-1 rounded-full border border-line bg-surface py-0.5 pl-2.5 pr-1 font-mono text-xs">
              {v}
              <button
                type="button"
                aria-label={`ลบ ${v}`}
                onClick={() => onChange(values.filter((x) => x !== v))}
                className="rounded-full p-0.5 text-muted hover:bg-surface-2 hover:text-danger"
              >
                <Icon name="close" size={12} />
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
