"use client";

import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { cn } from "@/components/ui/cn";
import { Icon } from "@/components/ui/icon";

/**
 * "+ สร้าง" in the top bar: start any document from any page. Alt+N opens it; while open, the underlined letter
 * (or ↑/↓ and Enter) picks an item. Only the documents this user may create are listed.
 */
export const ITEMS: {
  label: string;
  href: string;
  key: string;
  icon: string;
  perm: string;
}[] = [
  {
    label: "สร้างใบเบิก",
    href: "/requisitions/new",
    key: "R",
    icon: "requisition",
    perm: "requisition:create",
  },
  {
    label: "แจ้งซ่อม",
    href: "/maintenance/new",
    key: "M",
    icon: "maintenance",
    perm: "maintenance:create",
  },
  {
    label: "เบิกรถ",
    href: "/vehicle-trips/new",
    key: "T",
    icon: "vehicle",
    perm: "vehicle:use",
  },
  {
    label: "บันทึกบิลน้ำมัน",
    href: "/vehicle-trips/fuel",
    key: "F",
    icon: "fuel",
    perm: "vehicle:manage",
  },
  {
    label: "คืนวัสดุเหลือใช้",
    href: "/material-returns/new",
    key: "C",
    icon: "return",
    perm: "return:create",
  },
  {
    label: "สร้างใบสั่งซื้อ",
    href: "/purchase-orders/new",
    key: "P",
    icon: "purchase",
    perm: "po:write",
  },
  {
    label: "เพิ่มวัสดุ",
    href: "/materials/new",
    key: "W",
    icon: "materials",
    perm: "material:write",
  },
  {
    label: "เพิ่มอุปกรณ์",
    href: "/equipment/new",
    key: "E",
    icon: "equipment",
    perm: "equipment:write",
  },
  {
    label: "สร้างใบตรวจนับ",
    href: "/stocktakes/new",
    key: "S",
    icon: "check",
    perm: "stocktake:count",
  },
];

export function QuickCreate({ permissions }: { permissions: string[] }) {
  const router = useRouter();
  const items = ITEMS.filter((i) => permissions.includes(i.perm));
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(0);
  const wrap = useRef<HTMLDivElement>(null);
  const go = (href: string) => {
    setOpen(false);
    router.push(href);
  };

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.altKey && !e.ctrlKey && !e.metaKey && e.code === "KeyN") {
        e.preventDefault();
        setActive(0);
        setOpen((o) => !o);
        return;
      }
      if (!open) return;
      if (e.key === "Escape") return setOpen(false);
      if (e.key === "ArrowDown" || e.key === "ArrowUp") {
        e.preventDefault();
        setActive(
          (a) =>
            (a + (e.key === "ArrowDown" ? 1 : -1) + items.length) %
            items.length,
        );
        return;
      }
      if (e.key === "Enter" && items[active]) {
        e.preventDefault();
        go(items[active].href);
        return;
      }
      const hit = items.find((i) => e.code === `Key${i.key}`);
      if (hit && !e.ctrlKey && !e.metaKey) {
        e.preventDefault();
        go(hit.href);
      }
    };
    const onClick = (e: MouseEvent) =>
      open &&
      wrap.current &&
      !wrap.current.contains(e.target as Node) &&
      setOpen(false);
    document.addEventListener("keydown", onKey);
    document.addEventListener("mousedown", onClick);
    return () => {
      document.removeEventListener("keydown", onKey);
      document.removeEventListener("mousedown", onClick);
    };
  });

  if (!items.length) return null;
  return (
    <div ref={wrap} className="relative">
      <button
        type="button"
        onClick={() => (setActive(0), setOpen((o) => !o))}
        aria-haspopup="menu"
        aria-expanded={open}
        title="สร้างเอกสาร (Alt+N)"
        className="flex h-9 items-center gap-1 rounded-md bg-brand px-2.5 text-[13px] font-semibold text-white shadow-sm transition-colors hover:bg-brand/90 sm:px-3"
      >
        <Icon name="plus" size={16} />
        <span className="hidden sm:inline">สร้าง</span>
      </button>
      {open && (
        <div
          role="menu"
          aria-label="สร้างเอกสาร"
          className="absolute right-0 top-11 z-50 w-64 overflow-hidden rounded-lg border border-line bg-panel py-1 shadow-xl"
        >
          {items.map((i, idx) => (
            <button
              key={i.href}
              role="menuitem"
              type="button"
              onMouseEnter={() => setActive(idx)}
              onClick={() => go(i.href)}
              className={cn(
                "flex w-full items-center gap-2.5 px-3 py-2 text-left text-sm",
                idx === active ? "bg-surface-2 text-fg" : "text-fg/85",
              )}
            >
              <Icon name={i.icon} size={16} />
              <span className="flex-1">{i.label}</span>
              <kbd className="rounded border border-line bg-surface px-1.5 font-mono text-[10.5px] text-muted">
                {i.key}
              </kbd>
            </button>
          ))}
          <p className="border-t border-line px-3 py-1.5 text-[11px] text-muted">
            Alt+N เปิดเมนูนี้ · กดตัวอักษรเพื่อไปทันที · Ctrl+K ค้นหาหน้า
          </p>
        </div>
      )}
    </div>
  );
}
