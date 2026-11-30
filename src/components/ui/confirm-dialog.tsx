"use client";

import { usePathname } from "next/navigation";
import { useEffect, useRef, type ReactNode } from "react";
import { Button } from "./button";
import { cn } from "./cn";
import { Icon } from "./icon";
import { moduleIconFor } from "./page-icon";

/**
 * Confirmation / form dialog (SRS 2.3). Native <dialog>: focus trap, Esc to close, no stacked custom layers.
 * The body scrolls while the title and the confirm/cancel bar stay in view; `size="lg"` for dialogs with tables.
 * Destructive dialogs are red-marked and open with focus on "ยกเลิก", so Enter never deletes by accident.
 */
export function ConfirmDialog({
  open,
  title,
  description,
  children,
  confirmLabel = "ยืนยัน",
  cancelLabel = "ยกเลิก",
  danger,
  loading,
  size = "md",
  onConfirm,
  onCancel,
}: {
  open: boolean;
  title: string;
  description?: ReactNode;
  children?: ReactNode;
  confirmLabel?: string;
  cancelLabel?: string;
  danger?: boolean;
  loading?: boolean;
  size?: "md" | "lg";
  onConfirm: () => void;
  onCancel: () => void;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  const cancelRef = useRef<HTMLButtonElement>(null);
  // The header carries the module's icon (or a warning for destructive steps), matching the page behind it.
  const icon = danger ? "alert" : moduleIconFor(usePathname());
  useEffect(() => {
    const d = ref.current;
    if (!d) return;
    if (open && !d.open) {
      d.showModal();
      // With nothing to fill in, a destructive dialog starts on "ยกเลิก" (a field to fill in keeps the focus instead).
      if (danger && !d.querySelector("input, textarea, select")) cancelRef.current?.focus();
    }
    if (!open && d.open) d.close();
  }, [open, danger]);

  return (
    <dialog
      ref={ref}
      onCancel={(e) => {
        e.preventDefault();
        if (!loading) onCancel();
      }}
      className={cn(
        "max-h-[88vh] w-[calc(100%-2rem)] overflow-hidden rounded-modal border border-line bg-panel p-0 text-fg shadow-pop backdrop:bg-slate-900/50 open:flex open:flex-col",
        size === "lg" ? "max-w-2xl" : "max-w-md",
      )}
    >
      <div className={cn("relative flex items-start gap-3 border-b border-line px-6 py-4", danger && "bg-danger/[0.035]")}>
        <span className={cn("absolute inset-x-0 top-0 h-[3px]", danger ? "bg-danger" : "bg-brand")} aria-hidden="true" />
        <span
          className={cn("mt-0.5 flex h-9 w-9 shrink-0 items-center justify-center rounded-lg", danger ? "bg-danger/10 text-danger" : "bg-brand-soft text-brand ring-1 ring-brand/20")}
          aria-hidden="true"
        >
          <Icon name={icon} size={18} />
        </span>
        <div className="min-w-0">
          <h2 className="text-[17px] font-semibold leading-snug text-fg">{title}</h2>
          {description && <div className="mt-1 text-sm text-muted">{description}</div>}
        </div>
      </div>
      {children && <div className="scroll-thin min-h-0 flex-1 overflow-y-auto px-6 py-4 text-sm">{children}</div>}
      <div className="flex justify-end gap-2 border-t border-line bg-surface px-6 py-3">
        <Button ref={cancelRef} variant="secondary" onClick={onCancel} disabled={loading}>
          {cancelLabel}
        </Button>
        <Button variant={danger ? "danger" : "primary"} onClick={onConfirm} loading={loading} data-sound={danger ? "delete" : undefined}>
          {confirmLabel}
        </Button>
      </div>
    </dialog>
  );
}
