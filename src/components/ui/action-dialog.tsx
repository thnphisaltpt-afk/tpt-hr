"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { ApiError, apiFetch, useMutation } from "@/lib/client-api";
import { Button, buttonClass } from "./button";
import { cn } from "./cn";
import { ConfirmDialog } from "./confirm-dialog";
import { FormField } from "./form-field";
import { Icon } from "./icon";
import { useToast } from "./toast";

export interface ActionSpec {
  label: string;
  /** POST endpoint. */
  endpoint: string;
  /** HTTP method (default POST). */
  method?: "POST" | "PUT" | "DELETE";
  title?: string;
  description?: ReactNode;
  danger?: boolean;
  /** "reason" → required, sent as { reason }; "note" → optional, sent as { note }; undefined → no text box. */
  text?: "reason" | "note";
  successTitle?: string;
  /** Override the success toast with one built from the API response. */
  onSuccess?: (result: unknown) => { title: string; message?: string } | void;
  /** Extra body fields, or a builder that may return an error message instead of a body. */
  body?: () => Record<string, unknown> | string;
  /** Additional dialog content (e.g. a quantity table). */
  children?: ReactNode;
  size?: "md" | "lg";
  onOpen?: () => void;
  /** Navigate here after success instead of refreshing the page. */
  redirectTo?: string;
}

/** Controlled dialog that runs one action: confirm → API call (idempotent) → toast → refresh. */
export function ActionDialog({ spec, open, onClose }: { spec: ActionSpec; open: boolean; onClose: () => void }) {
  const router = useRouter();
  const toast = useToast();
  const [text, setText] = useState("");
  const [error, setError] = useState<string | null>(null);
  const run = useMutation((key: string, body: Record<string, unknown>) => apiFetch(spec.endpoint, { method: spec.method ?? "POST", body, idempotencyKey: key }));

  useEffect(() => {
    if (open) {
      setText("");
      setError(null);
    }
  }, [open]);

  async function confirm() {
    setError(null);
    if (spec.text === "reason" && !text.trim()) return setError("กรุณาระบุเหตุผล");
    const extra = spec.body?.() ?? {};
    if (typeof extra === "string") return setError(extra);
    const body = { ...extra, ...(spec.text === "reason" ? { reason: text } : spec.text === "note" && text ? { note: text } : {}) };
    try {
      const result = await run.run(body);
      const custom = spec.onSuccess?.(result);
      toast({ tone: "success", title: custom?.title ?? spec.successTitle ?? `${spec.label}เรียบร้อย`, message: custom?.message });
      onClose();
      if (spec.redirectTo) router.push(spec.redirectTo);
      router.refresh();
    } catch (err) {
      if (err instanceof ApiError) {
        const lines = Array.isArray(err.details) ? (err.details as unknown[]).filter((d): d is string => typeof d === "string") : [];
        setError([err.message, ...lines].join("\n"));
      } else setError("ทำรายการไม่สำเร็จ");
    }
  }

  return (
    <ConfirmDialog
      open={open}
      title={spec.title ?? spec.label}
      description={spec.description}
      danger={spec.danger}
      loading={run.loading}
      size={spec.size}
      confirmLabel={spec.danger ? spec.label : "ยืนยัน"}
      onConfirm={confirm}
      onCancel={onClose}
    >
      {(spec.children || spec.text || error) && (
        <div className="space-y-4">
          {spec.children}
          {spec.text && (
            <FormField label={spec.text === "reason" ? "เหตุผล" : "หมายเหตุ (ถ้ามี)"} htmlFor={`${spec.endpoint}-text`} required={spec.text === "reason"}>
              <textarea id={`${spec.endpoint}-text`} rows={2} className="input" value={text} onChange={(e) => setText(e.target.value)} maxLength={1000} />
            </FormField>
          )}
          {error && (
            <p role="alert" className="whitespace-pre-line rounded-md border border-danger/30 bg-danger/5 px-3 py-2 text-sm text-danger">
              {error}
            </p>
          )}
        </div>
      )}
    </ConfirmDialog>
  );
}

/** A single button that opens an action dialog. */
export function ActionButton({ spec, variant = "secondary" }: { spec: ActionSpec; variant?: "primary" | "secondary" | "ghost" | "danger" }) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <Button
        size="sm"
        variant={variant}
        onClick={() => {
          spec.onOpen?.();
          setOpen(true);
        }}
      >
        {spec.label}
      </Button>
      <ActionDialog spec={spec} open={open} onClose={() => setOpen(false)} />
    </>
  );
}

export type MenuItem =
  | { kind: "action"; spec: ActionSpec; primary?: boolean; show?: boolean }
  | { kind: "link"; label: string; href: string; primary?: boolean; show?: boolean; newTab?: boolean; icon?: string };

/**
 * The one way detail pages present actions: the next step as a single blue button,
 * everything else under "⋯" (destructive items last, in red). Dialogs live outside the menu
 * so closing the menu never closes an open dialog.
 */
export function ActionMenu({ items }: { items: MenuItem[] }) {
  const visible = items.filter((i) => i.show !== false);
  const primary = visible.find((i) => i.primary);
  const rest = visible.filter((i) => i !== primary).sort((a, b) => Number(isDanger(a)) - Number(isDanger(b)));
  const [openIdx, setOpenIdx] = useState<number | null>(null);
  const [menu, setMenu] = useState(false);
  const wrap = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!menu) return;
    const close = (e: MouseEvent) => !wrap.current?.contains(e.target as Node) && setMenu(false);
    const esc = (e: KeyboardEvent) => e.key === "Escape" && setMenu(false);
    document.addEventListener("mousedown", close);
    document.addEventListener("keydown", esc);
    return () => {
      document.removeEventListener("mousedown", close);
      document.removeEventListener("keydown", esc);
    };
  }, [menu]);

  if (visible.length === 0) return null;
  const openAction = (i: MenuItem) => {
    if (i.kind !== "action") return;
    i.spec.onOpen?.();
    setOpenIdx(visible.indexOf(i));
    setMenu(false);
  };

  return (
    <div className="flex items-center gap-2" ref={wrap}>
      {primary &&
        (primary.kind === "link" ? (
          <Link href={primary.href} target={primary.newTab ? "_blank" : undefined} className={buttonClass("primary", "md")}>
            {primary.label}
          </Link>
        ) : (
          <Button onClick={() => openAction(primary)}>{primary.spec.label}</Button>
        ))}
      {rest.length > 0 && (
        <div className="relative">
          <Button variant="secondary" aria-haspopup="menu" aria-expanded={menu} onClick={() => setMenu((v) => !v)} aria-label="คำสั่งเพิ่มเติม" className={menu ? "border-brand/45 bg-brand-soft/60" : undefined}>
            <span className="text-base leading-none tracking-widest">⋯</span>
            <span className="hidden sm:inline">{primary ? "เพิ่มเติม" : "ดำเนินการ"}</span>
            <span className={cn("hidden transition-transform duration-200 sm:inline", menu && "rotate-180")}>
              <Icon name="chevronDown" size={14} />
            </span>
          </Button>
          {menu && (
            <div role="menu" className="animate-pop absolute right-0 z-30 mt-1.5 min-w-52 rounded-lg border border-line bg-panel p-1 shadow-pop">
              {rest.map((i, k) => {
                const danger = isDanger(i);
                const cls = cn(
                  "group flex w-full items-center gap-2.5 rounded-md px-2.5 py-2 text-left text-sm transition-colors",
                  danger ? "text-danger hover:bg-danger/5" : "text-fg hover:bg-brand-soft",
                  danger && k > 0 && !isDanger(rest[k - 1]) && "mt-1 border-t border-line pt-2",
                );
                return i.kind === "link" ? (
                  <Link key={i.label} role="menuitem" href={i.href} target={i.newTab ? "_blank" : undefined} className={cls} onClick={() => setMenu(false)}>
                    <Icon name={i.icon ?? "arrowUpRight"} size={15} className="text-muted group-hover:text-brand" />
                    {i.label}
                  </Link>
                ) : (
                  <button key={i.spec.label} role="menuitem" className={cls} onClick={() => openAction(i)}>
                    <Icon name={danger ? "alert" : "arrowRight"} size={15} className={danger ? undefined : "text-muted group-hover:text-brand"} />
                    {i.spec.label}
                  </button>
                );
              })}
            </div>
          )}
        </div>
      )}
      {visible.map((i, idx) =>
        i.kind === "action" ? <ActionDialog key={`d-${i.spec.label}`} spec={i.spec} open={openIdx === idx} onClose={() => setOpenIdx(null)} /> : null,
      )}
    </div>
  );
}

const isDanger = (i: MenuItem) => i.kind === "action" && !!i.spec.danger;

/**
 * Quantity entry inside a dialog, with the reference numbers as proper columns
 * (e.g. "ขอ | อนุมัติแล้ว | คงเหลือ") instead of grey hint text under each name.
 */
export function QtyTable({
  rows,
  values,
  onChange,
  qtyLabel,
  infoHeaders = [],
}: {
  rows: { id: string; label: string; unit?: string; info?: (string | number)[]; max?: string }[];
  values: Record<string, string>;
  onChange: (id: string, v: string) => void;
  qtyLabel: string;
  infoHeaders?: string[];
}) {
  if (rows.length === 0) return <p className="text-sm text-muted">ไม่มีรายการที่ต้องดำเนินการ</p>;
  const n = (v: string | number) => (typeof v === "number" ? v.toLocaleString() : v);
  return (
    <div className="scroll-thin overflow-x-auto rounded-lg border border-line">
      <table className="w-full text-sm">
        <thead className="bg-surface text-[12px] text-muted">
          <tr>
            <th className="px-3 py-2 text-left font-medium">รายการ</th>
            {infoHeaders.map((h) => (
              <th key={h} className="whitespace-nowrap px-3 py-2 text-right font-medium">
                {h}
              </th>
            ))}
            <th className="w-32 px-3 py-2 text-right font-medium text-fg">{qtyLabel}</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((r) => (
            <tr key={r.id} className="border-t border-line">
              <td className="px-3 py-2.5">
                {r.label}
                {r.unit && <span className="ml-1 text-xs text-muted">({r.unit})</span>}
              </td>
              {infoHeaders.map((h, i) => (
                <td key={h} className="px-3 py-2.5 text-right tabular-nums text-muted">
                  {r.info?.[i] != null ? n(r.info[i]) : "-"}
                </td>
              ))}
              <td className="px-3 py-2">
                <input
                  type="number"
                  min={0}
                  step="any"
                  max={r.max}
                  className="input h-9 py-0 text-right font-medium"
                  value={values[r.id] ?? ""}
                  onChange={(e) => onChange(r.id, e.target.value)}
                  aria-label={`${qtyLabel} ${r.label}`}
                />
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
