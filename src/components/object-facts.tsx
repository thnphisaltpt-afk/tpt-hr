import { cn } from "@/components/ui/cn";
import { Icon } from "@/components/ui/icon";
import type { Advice } from "@/services/object-insight";

export interface Fact {
  label: string;
  value: string;
  note?: string;
  tone?: "danger" | "warning" | "success";
}

const ADVICE = {
  success: { box: "border-success/30 bg-success/[0.06]", ink: "text-success", icon: "check" },
  warning: { box: "border-warning/40 bg-warning/[0.08]", ink: "text-warning", icon: "alert" },
  danger: { box: "border-danger/35 bg-danger/[0.06]", ink: "text-danger", icon: "alert" },
  info: { box: "border-line bg-surface", ink: "text-muted", icon: "info" },
} as const;

/**
 * Object page strip (v1.44): the few figures that tell the state of one thing at a glance, and a plain recommendation
 * (repair or replace, reorder or not). Sits between the record's header and its details.
 */
export function ObjectFacts({ facts, advice }: { facts: Fact[]; advice: Advice }) {
  const a = ADVICE[advice.tone];
  return (
    <section aria-label="สรุปสถานะ" className="mb-5 grid gap-3 xl:grid-cols-[minmax(0,1fr)_20rem]">
      <dl className="grid grid-cols-2 gap-2 sm:grid-cols-3 lg:grid-cols-6">
        {facts.map((f) => (
          <div key={f.label} className="min-w-0 rounded-xl border border-line bg-panel px-3 py-2.5">
            <dt className="truncate text-[11.5px] text-muted">{f.label}</dt>
            <dd
              className={cn(
                "mt-0.5 truncate text-[17px] font-semibold tabular-nums",
                f.tone === "danger" && "text-danger",
                f.tone === "warning" && "text-warning",
                f.tone === "success" && "text-success",
              )}
            >
              {f.value}
            </dd>
            {f.note && <p className="truncate text-[11px] text-muted">{f.note}</p>}
          </div>
        ))}
      </dl>
      <div className={cn("flex items-start gap-3 rounded-xl border px-4 py-3", a.box)}>
        <Icon name={a.icon} size={20} className={cn("mt-0.5 shrink-0", a.ink)} />
        <div className="min-w-0">
          <p className="text-[11.5px] font-semibold uppercase tracking-wide text-muted">ข้อแนะนำ</p>
          <p className={cn("font-semibold", a.ink)}>{advice.title}</p>
          {advice.why && <p className="text-sm text-muted">{advice.why}</p>}
        </div>
      </div>
    </section>
  );
}
