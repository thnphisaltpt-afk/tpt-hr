"use client";

import { useRouter } from "next/navigation";
import { useEffect, useMemo, useRef, useState } from "react";
import { cn } from "@/components/ui/cn";
import { Icon } from "@/components/ui/icon";
import { ITEMS } from "./quick-create";
import type { NavItem } from "./nav";

interface Found {
  employees: { id: string; code: string; name: string; dept: string | null }[];
  documents: { kind: string; href: string; docNo: string; title: string; status: string }[];
}
interface Entry {
  key: string;
  group: string;
  label: string;
  hint?: string;
  icon: string;
  href: string;
}

const EMPTY: Found = { employees: [], documents: [] };
const norm = (s: string) => s.toLowerCase().replace(/\s+/g, " ").trim();

/**
 * Command bar. Ctrl+K anywhere (or click the search box): type a page name, an employee code or name, a document
 * number, or a short command —
 *   ลงเวลา <พนักงาน>  → clock in/out for that employee
 *   ลา <พนักงาน>      → new leave record for that employee
 *   OT <พนักงาน>      → new OT request for that employee
 * ↑ ↓ to move, Enter to open, Esc to close. Only what the user may see or do is offered.
 */
export function CommandPalette({ nav, permissions }: { nav: NavItem[]; permissions: string[] }) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [text, setText] = useState("");
  const [found, setFound] = useState<Found>(EMPTY);
  const [sel, setSel] = useState(0);
  const input = useRef<HTMLInputElement>(null);
  const dialog = useRef<HTMLDialogElement>(null);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.code === "KeyK") {
        e.preventDefault();
        setOpen(true);
      }
    };
    const onOpen = () => setOpen(true);
    document.addEventListener("keydown", onKey);
    window.addEventListener("em-command", onOpen);
    return () => {
      document.removeEventListener("keydown", onKey);
      window.removeEventListener("em-command", onOpen);
    };
  }, []);
  useEffect(() => {
    const d = dialog.current;
    if (!d) return;
    if (open && !d.open) {
      d.showModal();
      setText("");
      setFound(EMPTY);
      setSel(0);
      requestAnimationFrame(() => input.current?.focus());
    }
    if (!open && d.open) d.close();
  }, [open]);

  // Command words are stripped before searching ("ลา สมชาย" searches "สมชาย").
  const parsed = useMemo(() => {
    const t = text.trim();
    const m = t.match(/^(ลงเวลา|ลา|OT|โอที)\s+(.*)$/i);
    if (!m) return { verb: "", rest: t };
    return { verb: m[1].toUpperCase() === "โอที" ? "OT" : m[1].toUpperCase() === "OT" ? "OT" : m[1], rest: m[2].trim() };
  }, [text]);

  useEffect(() => {
    if (!open) return;
    const q = parsed.rest;
    if (!q) return setFound(EMPTY);
    const ctl = new AbortController();
    const t = setTimeout(() => {
      fetch(`/api/command?q=${encodeURIComponent(q)}`, { signal: ctl.signal, credentials: "same-origin" })
        .then((r) => (r.ok ? r.json() : EMPTY))
        .then((d: Found) => setFound(d))
        .catch(() => {});
    }, 140);
    return () => {
      clearTimeout(t);
      ctl.abort();
    };
  }, [parsed.rest, open]);

  const entries = useMemo<Entry[]>(() => {
    const out: Entry[] = [];
    const t = norm(text);
    const { verb } = parsed;
    const cmd = (perm: string, label: string, icon: string, href: (id: string) => string) => {
      if (!permissions.includes(perm)) return;
      for (const e of found.employees) out.push({ key: `c-${label}-${e.id}`, group: "คำสั่ง", label: `${label}: ${e.code} ${e.name}`, icon, href: href(e.id) });
    };
    if (verb === "ลงเวลา") cmd("time:clock_self", "ลงเวลา", "pin", (id) => `/time?employee=${id}`);
    if (verb === "ลา") cmd("leave:request", "แจ้งลา", "leave", (id) => `/leave/new?employee=${id}`);
    if (verb === "OT") cmd("ot:request", "ขอ OT", "timer", (id) => `/ot/new?employee=${id}`);
    if (!verb) {
      for (const n of nav.filter((x) => !t || norm(`${x.label} ${x.description ?? ""}`).includes(t)).slice(0, t ? 5 : 6))
        out.push({ key: `p-${n.href}`, group: "หน้า", label: n.label, hint: n.description, icon: n.icon, href: n.href });
      for (const c of ITEMS.filter((i) => permissions.includes(i.perm) && (!t || norm(i.label).includes(t))).slice(0, t ? 4 : 5))
        out.push({ key: `a-${c.href}`, group: "สร้างเอกสาร", label: c.label, icon: c.icon, href: c.href });
      for (const e of found.employees) out.push({ key: `e-${e.id}`, group: "พนักงาน", label: `${e.code} · ${e.name}`, hint: e.dept ?? undefined, icon: "users", href: `/employees/${e.id}` });
      for (const d of found.documents) out.push({ key: `d-${d.href}`, group: "เอกสาร", label: `${d.docNo} · ${d.title}`, hint: d.kind, icon: "file", href: d.href });
    }
    return out;
  }, [text, parsed, found, nav, permissions]);

  useEffect(() => setSel(0), [text]);
  const go = (e?: Entry) => {
    if (!e) {
      setOpen(false);
      return;
    }
    setOpen(false);
    router.push(e.href);
  };
  const onKey = (e: React.KeyboardEvent) => {
    if (e.key === "ArrowDown") {
      e.preventDefault();
      setSel((s) => Math.min(s + 1, Math.max(0, entries.length - 1)));
    } else if (e.key === "ArrowUp") {
      e.preventDefault();
      setSel((s) => Math.max(s - 1, 0));
    } else if (e.key === "Enter") {
      e.preventDefault();
      go(entries[sel]);
    }
  };
  useEffect(() => {
    dialog.current?.querySelector(`[data-i="${sel}"]`)?.scrollIntoView({ block: "nearest" });
  }, [sel]);

  let lastGroup = "";
  return (
    <dialog
      ref={dialog}
      onCancel={(e) => {
        e.preventDefault();
        setOpen(false);
      }}
      onClick={(e) => e.target === dialog.current && setOpen(false)}
      aria-label="แถบคำสั่ง"
      className="mt-[12vh] w-[calc(100%-2rem)] max-w-xl overflow-hidden rounded-2xl border border-line bg-panel p-0 text-fg shadow-pop backdrop:bg-slate-900/40"
    >
      <div className="flex items-center gap-2 border-b border-line px-4">
        <Icon name="search" size={18} className="text-muted" />
        <input
          ref={input}
          id="command-input"
          value={text}
          onChange={(e) => setText(e.target.value)}
          onKeyDown={onKey}
          placeholder="ค้นหาหน้า พนักงาน เลขที่เอกสาร หรือพิมพ์คำสั่ง เช่น ลา สมชาย"
          className="h-12 min-w-0 flex-1 bg-transparent text-[15px] outline-none"
          aria-label="ค้นหาหรือพิมพ์คำสั่ง"
          autoComplete="off"
        />
        <span className="kbd">Esc</span>
      </div>
      <ul className="scroll-thin max-h-[52vh] overflow-y-auto p-2" role="listbox">
        {entries.length === 0 && (
          <li className="px-3 py-6 text-center text-sm text-muted">
            {text.trim() ? "ไม่พบรายการที่ตรงกัน" : "พิมพ์ชื่อหน้า รหัสหรือชื่อพนักงาน เลขที่เอกสาร หรือคำสั่ง"}
          </li>
        )}
        {entries.map((e, i) => {
          const head = e.group !== lastGroup ? e.group : null;
          lastGroup = e.group;
          return (
            <li key={e.key}>
              {head && <p className="px-3 pb-1 pt-2 text-[11px] font-semibold uppercase tracking-wide text-muted">{head}</p>}
              <button
                type="button"
                data-i={i}
                role="option"
                aria-selected={i === sel}
                onMouseEnter={() => setSel(i)}
                onClick={() => go(e)}
                className={cn("flex w-full items-center gap-3 rounded-lg px-3 py-2 text-left text-sm", i === sel ? "bg-brand text-white" : "hover:bg-surface-2")}
              >
                <Icon name={e.icon} size={16} className={i === sel ? "text-white" : "text-muted"} />
                <span className="min-w-0 flex-1 truncate">{e.label}</span>
                {e.hint && <span className={cn("shrink-0 truncate text-xs", i === sel ? "text-white/80" : "text-muted")}>{e.hint}</span>}
              </button>
            </li>
          );
        })}
      </ul>
      <div className="flex flex-wrap gap-x-4 gap-y-1 border-t border-line bg-surface px-4 py-2 text-[11.5px] text-muted">
        <span>↑ ↓ เลือก · Enter เปิด</span>
        <span>คำสั่ง: ลงเวลา … · ลา … · OT …</span>
      </div>
    </dialog>
  );
}
