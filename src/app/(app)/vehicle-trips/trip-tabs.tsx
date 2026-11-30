import Link from "next/link";
import { cn } from "@/components/ui/cn";
import { Icon } from "@/components/ui/icon";

/** Switch between the trip list and the fuel-bill list. */
export function TripTabs({ active }: { active: "trips" | "fuel" }) {
  const tabs = [
    { key: "trips", href: "/vehicle-trips", label: "ใบเบิกรถ", icon: "vehicle" },
    { key: "fuel", href: "/vehicle-trips/fuel", label: "บิลน้ำมัน", icon: "fuel" },
  ];
  return (
    <nav
      aria-label="มุมมอง"
      className="mb-4 inline-flex gap-1 rounded-lg border border-line bg-panel p-1 shadow-card"
    >
      {tabs.map((t) => (
        <Link
          key={t.key}
          href={t.href}
          aria-current={t.key === active ? "page" : undefined}
          className={cn(
            "group flex items-center gap-2 whitespace-nowrap rounded-md px-3.5 py-1.5 text-sm transition-colors",
            t.key === active
              ? "bg-brand-soft font-semibold text-fg ring-1 ring-brand/25"
              : "font-medium text-muted hover:bg-surface-2 hover:text-fg",
          )}
        >
          <Icon
            name={t.icon}
            size={15}
            className={t.key === active ? "text-brand" : undefined}
          />
          {t.label}
        </Link>
      ))}
    </nav>
  );
}
