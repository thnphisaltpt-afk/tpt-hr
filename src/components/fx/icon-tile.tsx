import type { CSSProperties } from "react";
import { cn } from "@/components/ui/cn";
import { Icon } from "@/components/ui/icon";

export type TileTone = "brand" | "info" | "success" | "warning" | "danger" | "steel";

/**
 * Premium icon tile for the dashboard and login: a gradient tile with a glossy top edge and a coloured drop glow,
 * a soft glow under the icon (duotone), and a light sweep on hover of the surrounding `group`.
 */
export function IconTile({ icon, tone = "brand", size = 44, className }: { icon: string; tone?: TileTone; size?: number; className?: string }) {
  const iconSize = Math.round(size * 0.46);
  return (
    <span className={cn("icon-tile relative inline-flex shrink-0 items-center justify-center overflow-hidden", `icon-tile-${tone}`, className)} style={{ width: size, height: size, borderRadius: Math.round(size * 0.3) }} aria-hidden="true">
      <span className="icon-tile-sheen" />
      <Icon name={icon} size={iconSize} strokeWidth={3.2} duotone={false} className="absolute opacity-40 blur-[3px]" />
      <Icon name={icon} size={iconSize} strokeWidth={2} duotone={false} className="relative drop-shadow-[0_1px_0_rgb(0_0_0/0.18)]" />
    </span>
  );
}

/**
 * Extruded 3D icon for the sidebar: four darker copies stacked behind the face give it thickness, seen as the icon
 * turns (rest: slight tilt; hover: turns further; current page: slow sway). Needs an `icon-3d-stage` parent for
 * perspective. Pure CSS, so every menu item costs no script.
 */
export function Icon3D({ name, size = 17 }: { name: string; size?: number }) {
  return (
    <span className="icon-3d" aria-hidden="true">
      {[4, 3, 2, 1].map((z) => (
        <span key={z} className="icon-3d-layer" style={{ "--z": z } as CSSProperties}>
          <Icon name={name} size={size} duotone={false} />
        </span>
      ))}
      <span className="icon-3d-face">
        <Icon name={name} size={size} />
      </span>
    </span>
  );
}
