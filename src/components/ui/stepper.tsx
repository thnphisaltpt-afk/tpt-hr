import { cn } from "./cn";
import { Icon } from "./icon";

export interface Step {
  label: string;
  /** Document statuses that mean "currently at this step". */
  statuses: string[];
}

/**
 * Where a document is in its workflow and what comes next. Statuses not on the path (cancelled, rejected)
 * are shown as a stopped bar with the reason label instead.
 */
export function Stepper({ steps, status, stoppedLabel }: { steps: Step[]; status: string; stoppedLabel?: string }) {
  const current = steps.findIndex((s) => s.statuses.includes(status));
  const stopped = current === -1;
  return (
    <ol className="scroll-thin flex w-full items-center gap-1 overflow-x-auto py-1 text-xs sm:text-[13px]" aria-label="ขั้นตอนของเอกสาร">
      {steps.map((s, i) => {
        const done = !stopped && i < current;
        const now = !stopped && i === current;
        const last = i === steps.length - 1;
        const finished = now && last; // the final step reached = complete
        return (
          <li key={s.label} className="flex min-w-0 flex-1 items-center gap-1 last:flex-none" aria-current={now ? "step" : undefined}>
            <span className="flex shrink-0 items-center gap-2">
              <span
                className={cn(
                  "flex h-6 w-6 items-center justify-center rounded-full border font-mono text-[11px] font-semibold transition-colors",
                  done || finished
                    ? "border-success bg-success text-white"
                    : now
                      ? "border-brand bg-brand text-on-brand ring-4 ring-brand/15"
                      : stopped
                        ? "border-line bg-surface text-muted/70"
                        : "border-line-strong bg-panel text-muted",
                )}
              >
                {done || finished ? <Icon name="check" size={12} strokeWidth={3} /> : i + 1}
              </span>
              {/* On phones only the current step is labelled; the others are numbered dots (label kept for screen readers). */}
              <span className={cn("whitespace-nowrap", now ? "font-semibold text-fg" : cn("sr-only sm:not-sr-only", done ? "font-medium text-fg" : "text-muted"))}>{s.label}</span>
            </span>
            {!last && <span className={cn("mx-1.5 h-[2px] min-w-4 flex-1 rounded-full", done ? "bg-success" : "bg-line")} aria-hidden="true" />}
          </li>
        );
      })}
      {stopped && (
        <li className="ml-2 flex shrink-0 items-center gap-1.5 rounded-md bg-danger/10 px-2 py-1 font-semibold text-danger ring-1 ring-inset ring-danger/25">
          <Icon name="alert" size={13} />
          {stoppedLabel ?? "ยุติแล้ว"}
        </li>
      )}
    </ol>
  );
}

/** Workflows per document type (SRS 5.3, 8.3, 9.3, 10.3, 11.3, 7.3). */
export const WORKFLOWS = {
  requisition: [
    { label: "ร่าง", statuses: ["DRAFT"] },
    { label: "รออนุมัติ", statuses: ["PENDING_APPROVAL"] },
    { label: "รอจ่าย", statuses: ["APPROVED"] },
    { label: "จ่ายบางส่วน", statuses: ["PARTIALLY_ISSUED"] },
    { label: "จ่ายครบ", statuses: ["ISSUED"] },
  ],
  purchaseOrder: [
    { label: "ร่าง", statuses: ["DRAFT"] },
    { label: "รออนุมัติ", statuses: ["PENDING_APPROVAL"] },
    { label: "อนุมัติ", statuses: ["APPROVED"] },
    { label: "สั่งซื้อแล้ว", statuses: ["ORDERED"] },
    { label: "รับบางส่วน", statuses: ["PARTIALLY_RECEIVED"] },
    { label: "รับครบ", statuses: ["RECEIVED"] },
  ],
  loan: [
    { label: "ร่าง", statuses: ["DRAFT"] },
    { label: "รออนุมัติ", statuses: ["PENDING_APPROVAL"] },
    { label: "รอจ่ายอุปกรณ์", statuses: ["APPROVED"] },
    { label: "กำลังยืม", statuses: ["ON_LOAN"] },
    { label: "คืนบางส่วน", statuses: ["PARTIALLY_RETURNED"] },
    { label: "คืนครบ", statuses: ["RETURNED"] },
  ],
  maintenance: [
    { label: "แจ้งซ่อม", statuses: ["NEW"] },
    { label: "ตรวจสอบ/อนุมัติ", statuses: ["INSPECTING", "PENDING_APPROVAL"] },
    { label: "กำลังซ่อม", statuses: ["IN_PROGRESS", "WAITING_PARTS"] },
    { label: "ปิดงาน", statuses: ["COMPLETED", "UNREPAIRABLE"] },
  ],
  materialReturn: [
    { label: "ส่งคืน", statuses: ["DRAFT"] },
    { label: "รอตรวจรับ", statuses: ["SUBMITTED"] },
    { label: "ตรวจรับแล้ว", statuses: ["ACCEPTED"] },
  ],
  stocktake: [
    { label: "กำลังนับ", statuses: ["DRAFT", "COUNTING"] },
    { label: "รออนุมัติ", statuses: ["SUBMITTED"] },
    { label: "อนุมัติแล้ว", statuses: ["APPROVED"] },
  ],
} satisfies Record<string, Step[]>;
