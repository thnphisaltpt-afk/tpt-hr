"use client";

import { createContext, useCallback, useContext, useState, type ReactNode } from "react";
import { cn } from "./cn";
import { playUISound } from "@/lib/ui-sound";
import { Icon } from "./icon";

type ToastTone = "success" | "error" | "info";
interface Toast {
  id: number;
  tone: ToastTone;
  title: string;
  message?: string;
}

const ToastContext = createContext<(t: Omit<Toast, "id">) => void>(() => {});

const TONE: Record<ToastTone, { tile: string; bar: string; icon: string }> = {
  success: { tile: "bg-success/10 text-success", bar: "bg-success", icon: "check" },
  error: { tile: "bg-danger/10 text-danger", bar: "bg-danger", icon: "alert" },
  info: { tile: "bg-info/10 text-info", bar: "bg-info", icon: "info" },
};
const DURATION: Record<ToastTone, number> = { success: 4500, info: 4500, error: 9000 };

/** Success/error feedback after saving (SRS 2.3). Errors stay longer so they can be read. */
export function ToastProvider({ children }: { children: ReactNode }) {
  const [toasts, setToasts] = useState<Toast[]>([]);
  const dismiss = useCallback((id: number) => setToasts((ts) => ts.filter((t) => t.id !== id)), []);
  const show = useCallback(
    (t: Omit<Toast, "id">) => {
      const id = Date.now() + Math.random();
      setToasts((ts) => [...ts.slice(-3), { ...t, id }]);
      // Toasts are shown only after the server answered, so the sound always matches a real result.
      if (t.tone === "success") playUISound("success");
      else if (t.tone === "error") playUISound("error");
      setTimeout(() => dismiss(id), DURATION[t.tone]);
    },
    [dismiss],
  );

  return (
    <ToastContext.Provider value={show}>
      {children}
      {/* Bottom-right, narrow, above content but clear of the header and primary actions. */}
      <div aria-live="polite" className="no-print pointer-events-none fixed inset-x-4 bottom-4 z-50 flex flex-col items-end gap-2 sm:left-auto sm:w-[380px]">
        {toasts.map((t) => (
          <div
            key={t.id}
            role={t.tone === "error" ? "alert" : "status"}
            className="animate-toast pointer-events-auto relative w-full overflow-hidden rounded-lg border border-line bg-panel shadow-pop"
          >
            <div className="flex gap-3 p-3 pr-2.5">
              <span className={cn("flex h-8 w-8 shrink-0 items-center justify-center rounded-md", TONE[t.tone].tile, t.tone === "success" && "toast-check animate-badge")}>
                <Icon name={TONE[t.tone].icon} size={17} />
              </span>
              <div className="min-w-0 flex-1 pt-0.5">
                <p className="text-sm font-semibold text-fg">{t.title}</p>
                {t.message && <p className="mt-0.5 whitespace-pre-line text-[13px] text-muted">{t.message}</p>}
              </div>
              <button onClick={() => dismiss(t.id)} className="h-7 w-7 shrink-0 rounded-md text-muted transition-colors hover:bg-surface-2 hover:text-fg" aria-label="ปิด">
                <Icon name="close" size={15} className="mx-auto" />
              </button>
            </div>
            <span className={cn("toast-timer absolute inset-x-0 bottom-0 h-[3px] opacity-70", TONE[t.tone].bar)} style={{ animationDuration: `${DURATION[t.tone]}ms` }} aria-hidden="true" />
          </div>
        ))}
      </div>
    </ToastContext.Provider>
  );
}

export const useToast = () => useContext(ToastContext);
