"use client";

import { usePathname } from "next/navigation";
import { navFor } from "@/components/layout/nav";
import { IconTile } from "@/components/fx/icon-tile";
import { cn } from "./cn";

/** Icon of the module the current page belongs to (from the menu), so every page header carries its section mark. */
export function moduleIconFor(pathname: string) {
  if (pathname.startsWith("/search")) return "search";
  if (pathname.startsWith("/profile")) return "user";
  return navFor(pathname)?.icon ?? "dashboard";
}

/** The module icon at the start of page and detail headers: a premium gradient tile that floats gently. */
export function PageIcon({ icon, size = 48, className }: { icon?: string; size?: number; className?: string }) {
  const pathname = usePathname();
  return (
    <span className={cn("icon-float shrink-0", className)} aria-hidden="true">
      <IconTile icon={icon ?? moduleIconFor(pathname)} size={size} />
    </span>
  );
}
