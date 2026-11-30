"use client";

import { useRouter } from "next/navigation";
import { useEffect, useMemo, useRef, useState } from "react";
import { cn } from "@/components/ui/cn";
import { Icon } from "@/components/ui/icon";
import { toBase, type Pack } from "@/lib/pack";
import { ITEMS } from "./quick-create";
import type { NavItem } from "./nav";

interface Found {
  materials: { id: string; code: string; name: string; unit: string; onHand: number; packs: Pack[] }[];
  equipment: { id: string; code: string; name: string; status: string }[];
  documents: { kind: string; href: string; docNo: string; title: string; status: string }[];
  vehicles: { id: string; plateNo: string; title: string }[];
}
interface Entry {
  key: string;
  group: string;
  label: string;
  hint?: string;
  icon: string;
  href: string;
}

const EMPTY: Found = { materials: [], equipment: [], documents: [], vehicles: [] };
const norm = (s: string) => s.toLowerCase().replace(/\s+/g, " ").trim();

/**
 * Command bar (v1.45, phase 4 of the v2 structure). Ctrl+K anywhere (or click the search box): type a page name, a
 * code or document number, or a short command —
 *   เบิก <วัสดุ> [จำนวน] [หน่วย]   → new requisition with that line filled in (packs converted: 2 โหล = 24 ชิ้น)
 *   แจ้งซ่อม <อุปกรณ์>            → new repair report for that piece of equipment
 *   รับของ / รับสินค้า <เลขที่ PO>  → the purchase order, ready to receive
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

  // Command words are stripped before searching records ("เบิก ถุงมือ 2 โหล" searches "ถุงมือ").
  const parsed = useMemo(() => {
    const t = text.trim();
    const m = t.match(/^(เบิก|แจ้งซ่อม|ซ่อม|รับของ|รับสินค้า)\s*(.*)$/);
    if (!m) return { verb: "", rest: t, qty: null as number | null, unit: "" };
    let rest = m[2];
    const q = rest.match(/\s(\d+(?:\.\d+)?)\s*([^\d\s]*)\s*$/);
    let qty: number | null = null, unit = "";
    if (q) {
      qty = Number(q[1]);
      unit = q[2];
      rest = rest.slice(0, q.index).trim();
    }
    return { verb: m[1], rest, qty, unit };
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
    if (verb === "เบิก" && permissions.includes("requisition:create"))
      for (const m of found.materials) {
        const base = parsed.qty != null ? toBase(parsed.qty, parsed.unit || m.unit, m.unit, m.packs) : 1;
        if (base == null) continue;
        const shown = parsed.qty != null && parsed.unit && parsed.unit !== m.unit ? `${parsed.qty} ${parsed.unit} (${base} ${m.unit})` : `${base} ${m.unit}`;
        out.push({
          key: `c-req-${m.id}`,
          group: "คำสั่ง",
          label: `สร้างใบเบิก: ${m.name} × ${shown}`,
          hint: base > m.onHand ? `คงเหลือ ${m.onHand} ${m.unit} · ไม่พอ` : `คงเหลือ ${m.onHand} ${m.unit}`,
          icon: "requisition",
          href: `/requisitions/new?material=${m.id}&qty=${base}`,
        });
      }
    if ((verb === "แจ้งซ่อม" || verb === "ซ่อม") && permissions.includes("maintenance:create"))
      for (const e of found.equipment)
        out.push({ key: `c-mt-${e.id}`, group: "คำสั่ง", label: `แจ้งซ่อม: ${e.code} ${e.name}`, icon: "maintenance", href: `/maintenance/new?equipmentId=${e.id}` });
    if ((verb === "รับของ" || verb === "รับสินค้า") && permissions.includes("po:receive"))
      for (const d of found.documents.filter((x) => x.kind === "ใบสั่งซื้อ"))
        out.push({ key: `c-gr-${d.href}`, group: "คำสั่ง", label: `รับสินค้า: ${d.docNo} · ${d.title}`, icon: "purchase", href: d.href });
    if (!verb) {
      for (const n of nav.filter((x) => !t || norm(`${x.label} ${x.description ?? ""}`).includes(t)).slice(0, t ? 5 : 6))
        out.push({ key: `p-${n.href}`, group: "หน้า", label: n.label, hint: n.description, icon: n.icon, href: n.href });
      for (const c of ITEMS.filter((i) => permissions.includes(i.perm) && (!t || norm(i.label).includes(t))).slice(0, t ? 4 : 5))
        out.push({ key: `a-${c.href}`, group: "สร้างเอกสาร", label: c.label, icon: c.icon, href: c.href });
      for (const m of found.materials) out.push({ key: `m-${m.id}`, group: "วัสดุ", label: `${m.code} · ${m.name}`, hint: `คงเหลือ ${m.onHand} ${m.unit}`, icon: "materials", href: `/materials/${m.id}` });
      for (const e of found.equipment) out.push({ key: `e-${e.id}`, group: "อุปกรณ์", label: `${e.code} · ${e.name}`, icon: "equipment", href: `/equipment/${e.id}` });
      for (const d of found.documents) out.push({ key: `d-${d.href}`, group: "เอกสาร", label: `${d.docNo} · ${d.title}`, hint: d.kind, icon: "report", href: d.href });
      for (const v of found.vehicles) out.push({ key: `v-${v.id}`, group: "รถยนต์", label: `${v.plateNo}${v.title ? ` · ${v.title}` : ""}`, icon: "vehicle", href: `/vehicles/${v.id}` });
    }
    return out;
  }, [text, parsed, found, nav, permissions]);

  useEffect(() => setSel(0), [text]);
  const go = (e?: Entry) => {
    if (!e) {
      if (text.trim()) {
        const to = `/search?q=${encodeURIComponent(text.trim())}`;
        // already on /search: a same-page query change does not show in the production build (see SamePageLinks)
        if (window.location.pathname === "/search") window.location.assign(to);
        else router.push(to);
      }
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
          placeholder="ค้นหา หรือพิมพ์คำสั่ง เช่น เบิก ถุงมือ 2 โหล"
          className="h-12 min-w-0 flex-1 bg-transparent text-[15px] outline-none"
          aria-label="ค้นหาหรือพิมพ์คำสั่ง"
          autoComplete="off"
        />
        <span className="kbd">Esc</span>
      </div>
      <ul className="scroll-thin max-h-[52vh] overflow-y-auto p-2" role="listbox">
        {entries.length === 0 && (
          <li className="px-3 py-6 text-center text-sm text-muted">
            {text.trim() ? "ไม่พบ · กด Enter เพื่อค้นหาทั้งระบบ" : "พิมพ์ชื่อหน้า รหัส เลขที่เอกสาร หรือคำสั่ง"}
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
        <span>คำสั่ง: เบิก … · แจ้งซ่อม … · รับของ PO-…</span>
      </div>
    </dialog>
  );
}
