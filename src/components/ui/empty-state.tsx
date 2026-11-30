import type { ReactNode } from "react";
import { IconTile } from "@/components/fx/icon-tile";

export function EmptyState({
  title = "ไม่พบข้อมูล",
  description,
  icon = "inbox",
  action,
}: {
  title?: string;
  description?: ReactNode;
  icon?: string;
  action?: ReactNode;
}) {
  return (
    <div className="flex flex-col items-center justify-center px-4 py-14 text-center">
      {/* An empty bay: the icon floats inside a slowly turning dashed orbit, waiting for its first record. */}
      <span className="relative mb-5 flex h-24 w-24 items-center justify-center" aria-hidden="true">
        <span className="empty-orbit absolute inset-0 rounded-full border-2 border-dashed border-brand/25" />
        <span className="absolute inset-3 rounded-full bg-gradient-to-br from-brand-soft to-transparent" />
        <span className="icon-float relative">
          <IconTile icon={icon} size={48} />
        </span>
      </span>
      <p className="rise-in text-[15px] font-semibold text-fg">{title}</p>
      {description && <p className="rise-in mt-1 max-w-md text-sm text-muted [animation-delay:120ms]">{description}</p>}
      {action && <div className="rise-in mt-5 [animation-delay:200ms]">{action}</div>}
    </div>
  );
}
