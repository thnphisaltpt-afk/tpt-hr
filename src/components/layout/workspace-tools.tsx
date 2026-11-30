"use client";

import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { Icon } from "@/components/ui/icon";
import { NAV_GROUP_LABEL, type NavItem } from "./nav";

/** Uses the same permission-filtered navigation as the sidebar. */
export function WorkspaceTools({ nav }: { nav: NavItem[] }) {
  const dialog = useRef<HTMLDialogElement>(null);
  const input = useRef<HTMLInputElement>(null);
  const router = useRouter();
  const [query, setQuery] = useState("");
  const [selected, setSelected] = useState(0);
  const [quiet, setQuiet] = useState(false);
  const matches = nav.filter((n) =>
    `${n.label} ${n.href} ${NAV_GROUP_LABEL[n.group]}`
      .toLocaleLowerCase()
      .includes(query.trim().toLocaleLowerCase()),
  );
  const show = () => {
    setQuery("");
    setSelected(0);
    if (!dialog.current?.open) dialog.current?.showModal();
    requestAnimationFrame(() => input.current?.focus());
  };
  const go = (href: string) => {
    dialog.current?.close();
    router.push(href);
  };
  useEffect(() => {
    try {
      setQuiet(localStorage.getItem("em-motion") === "reduced");
    } catch {}
    const onKey = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.code === "KeyK") {
        e.preventDefault();
        show();
      }
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, []);
  useEffect(() => {
    document.documentElement.dataset.motion = quiet ? "reduced" : "full";
    window.dispatchEvent(new Event("em-motion-change"));
  }, [quiet]);
  useEffect(() => {
    dialog.current
      ?.querySelector(`[data-option="${selected}"]`)
      ?.scrollIntoView({ block: "nearest" });
  }, [selected]);
  const toggle = () =>
    setQuiet((q) => {
      try {
        localStorage.setItem("em-motion", q ? "full" : "reduced");
      } catch {}
      return !q;
    });
  return (
    <>
      <div className="workspace-tools no-print">
        <button
          type="button"
          onClick={show}
          className="workspace-launch"
          aria-label="เปิดเมนูด่วน (Ctrl+K)"
        >
          <Icon name="search" size={16} />
          <span className="hidden xl:inline">เมนูด่วน</span>
          <kbd className="hidden sm:inline">Ctrl K</kbd>
        </button>
        <button
          type="button"
          onClick={toggle}
          className="motion-switch"
          aria-pressed={quiet}
          title={quiet ? "เปิดแอนิเมชัน" : "ลดแอนิเมชัน"}
          aria-label="ลดแอนิเมชัน"
        >
          <Icon name={quiet ? "check" : "activity"} size={16} />
        </button>
      </div>
      <dialog
        ref={dialog}
        className="command-dialog"
        aria-labelledby="command-title"
        onClick={(e) => {
          if (e.target === dialog.current) {
            const r = dialog.current.getBoundingClientRect();
            if (
              e.clientX < r.left ||
              e.clientX > r.right ||
              e.clientY < r.top ||
              e.clientY > r.bottom
            )
              dialog.current.close();
          }
        }}
      >
        <div className="command-top">
          <span id="command-title">ไปยังพื้นที่ทำงาน</span>
          <button type="button" onClick={toggle} aria-pressed={quiet}>
            {quiet ? "แอนิเมชัน: ลดการเคลื่อนไหว" : "แอนิเมชัน: เปิด"}
          </button>
          <button
            type="button"
            onClick={() => dialog.current?.close()}
            aria-label="ปิดเมนูด่วน"
          >
            Esc
          </button>
        </div>
        <form
          onSubmit={(e) => {
            e.preventDefault();
            if (query.trim())
              go(`/search?q=${encodeURIComponent(query.trim())}`);
          }}
        >
          <div className="command-search">
            <Icon name="search" size={22} />
            <input
              ref={input}
              value={query}
              placeholder="ค้นหาเมนู หรือค้นหาข้อมูล…"
              aria-label="ค้นหาเมนู"
              role="combobox"
              aria-autocomplete="list"
              aria-expanded="true"
              aria-controls="command-results"
              aria-activedescendant={
                matches[selected] ? `command-option-${selected}` : undefined
              }
              onChange={(e) => {
                setQuery(e.target.value);
                setSelected(0);
              }}
              onKeyDown={(e) => {
                if (e.key === "ArrowDown" || e.key === "ArrowUp") {
                  e.preventDefault();
                  setSelected((s) =>
                    matches.length
                      ? (s +
                          (e.key === "ArrowDown" ? 1 : -1) +
                          matches.length) %
                        matches.length
                      : 0,
                  );
                }
                if (e.key === "Enter" && matches[selected]) {
                  e.preventDefault();
                  go(matches[selected].href);
                }
              }}
            />
          </div>
          <div
            id="command-results"
            role="listbox"
            aria-label="เมนูที่ค้นพบ"
            className="command-results"
          >
            {matches.map((n, i) => (
              <div
                key={n.href}
                id={`command-option-${i}`}
                role="option"
                aria-selected={i === selected}
                data-option={i}
                className="command-option"
                onPointerMove={() => setSelected(i)}
                onClick={() => go(n.href)}
              >
                <span className="command-icon">
                  <Icon name={n.icon} size={19} />
                </span>
                <span>
                  <strong>{n.label}</strong>
                  <small>{NAV_GROUP_LABEL[n.group]}</small>
                </span>
                <Icon name="arrowRight" size={15} />
              </div>
            ))}
            {!matches.length && <p className="command-empty">ไม่พบเมนูที่ตรงกัน</p>}
          </div>
          {query.trim() && (
            <button type="submit" className="command-global">
              <Icon name="search" size={16} />
              ค้นหาข้อมูล “{query}” ในระบบ
              <Icon name="arrowRight" size={15} />
            </button>
          )}
        </form>
        <div className="command-footer">
          <span>↑ ↓ เลือกเมนู · Enter เปิด</span>
          <span>EquipManage Workspace</span>
        </div>
      </dialog>
    </>
  );
}
