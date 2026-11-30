import { Badge } from "@/components/ui/badge";
import { fmtDay } from "@/lib/format";
import {
  REMINDER_LABEL,
  type Reminder,
  type ReminderKind,
} from "@/lib/vehicle-reminders";

const TONE = { overdue: "danger", soon: "warning", ok: "success" } as const;
const ALL: ReminderKind[] = ["TAX", "ACT", "INSURANCE", "SERVICE"];

/** Tax / พ.ร.บ. / insurance / service rows with a coloured state; kinds not set yet say so. */
export function ReminderList({
  reminders,
  rows = [],
}: {
  reminders: Reminder[];
  rows?: { label: string; value: string }[];
}) {
  const by = new Map(reminders.map((r) => [r.kind, r]));
  return (
    <dl className="space-y-2.5 text-sm">
      {ALL.map((k) => {
        const r = by.get(k);
        return (
          <div key={k} className="flex items-start justify-between gap-3">
            <dt className="text-muted">{REMINDER_LABEL[k]}</dt>
            <dd className="text-right">
              {r ? (
                <>
                  {r.dueAt && (
                    <span className="block font-medium">{fmtDay(r.dueAt)}</span>
                  )}
                  <Badge tone={TONE[r.state]}>{r.text}</Badge>
                </>
              ) : (
                <span className="text-muted">ยังไม่ได้ระบุ</span>
              )}
            </dd>
          </div>
        );
      })}
      {rows.map((r) => (
        <div
          key={r.label}
          className="flex items-start justify-between gap-3 border-t border-line pt-2.5"
        >
          <dt className="text-muted">{r.label}</dt>
          <dd className="text-right font-medium">{r.value}</dd>
        </div>
      ))}
    </dl>
  );
}

/** Worst reminder as one small badge for lists (nothing when all are fine or unset). */
export function ReminderBadge({ reminders }: { reminders: Reminder[] }) {
  const worst = reminders.find((r) => r.state !== "ok");
  if (!worst) return null;
  const more = reminders.filter((r) => r.state !== "ok").length - 1;
  return (
    <Badge tone={TONE[worst.state]}>
      {REMINDER_LABEL[worst.kind]} {worst.text}
      {more > 0 ? ` +${more}` : ""}
    </Badge>
  );
}
