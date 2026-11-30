"use client";

import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { Inspector } from "@/components/ui/command";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { cn } from "@/components/ui/cn";
import { EmptyState } from "@/components/ui/empty-state";
import { Icon } from "@/components/ui/icon";
import { useToast } from "@/components/ui/toast";
import { apiFetch, useMutation } from "@/lib/client-api";
import { fmtDateTime } from "@/lib/format";
import type { Tone } from "@/lib/status-labels";

interface Item {
  id: string;
  type: string;
  typeLabel: string;
  title: string;
  body: string | null;
  link: string;
  occurredAt: string;
  read: boolean;
  today: boolean;
  resolved: boolean;
}

const TONE: Record<string, Tone> = {
  EQUIPMENT_EXPIRED: "danger",
  BACKUP_OVERDUE: "danger",
  VEHICLE_DOC_DUE: "warning",
  VEHICLE_SERVICE_DUE: "warning",
  OUT_OF_STOCK: "danger",
  LOAN_OVERDUE: "danger",
  LOW_STOCK: "warning",
  LOAN_DUE_SOON: "warning",
  MAINTENANCE_WAITING_PARTS: "warning",
  WEEKLY_SUMMARY: "info",
};
const TILE: Record<Tone, string> = {
  neutral: "bg-surface text-muted ring-line",
  brand: "bg-brand-soft text-brand ring-brand/20",
  info: "bg-info/[0.07] text-info ring-info/20",
  success: "bg-success/[0.08] text-success ring-success/20",
  warning: "bg-warning/10 text-warning ring-warning/25",
  danger: "bg-danger/[0.07] text-danger ring-danger/20",
};
/** The module icon for a notification type, so the list scans by subject. */
const iconFor = (type: string) =>
  type.startsWith("EQUIPMENT")
    ? "equipment"
    : type.includes("STOCK")
      ? "materials"
      : type.startsWith("LOAN")
        ? "loan"
        : type.startsWith("MAINTENANCE")
          ? "maintenance"
          : type.startsWith("REQUISITION")
            ? "requisition"
            : type.startsWith("PO") || type.startsWith("PURCHASE")
              ? "purchase"
              : type.startsWith("VEHICLE") || type.startsWith("TRIP")
                ? "vehicle"
                : "bell";

export function NotificationList({ items }: { items: Item[] }) {
  const router = useRouter();
  const toast = useToast();
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const mark = useMutation((key: string, body: Record<string, unknown>) =>
    apiFetch<{ updated: number }>("/api/notifications", {
      body,
      idempotencyKey: key,
    }),
  );

  // v1.35: opening this page counts as having seen everything on it, so the bell only counts what is new since
  // the last visit (work still waiting lives in “งานวันนี้”). The rows keep their unread highlight for this visit.
  const seen = useRef(false);
  useEffect(() => {
    if (seen.current || !items.some((n) => !n.read)) return;
    seen.current = true;
    apiFetch("/api/notifications", { body: { all: true } }).catch(() => undefined);
  }, [items]);

  async function open(n: Item) {
    if (!n.read) await mark.run({ ids: [n.id] }).catch(() => undefined); // opening still works if marking fails
    router.push(n.link);
    router.refresh();
  }

  async function markAll() {
    const r = await mark.run({ all: true });
    toast({
      tone: "success",
      title: `ทำเครื่องหมายอ่านแล้ว ${r?.updated ?? 0} รายการ`,
    });
    router.refresh();
  }

  if (items.length === 0) {
    return (
      <div className="card">
        <EmptyState
          icon="bell"
          title="ไม่มีการแจ้งเตือน"
          description="ไม่มีรายการที่ต้องดำเนินการในขณะนี้"
        />
      </div>
    );
  }
  const unread = items.filter((i) => !i.read).length;
  const picked = items.find((i) => i.id === selectedId) ?? items[0];
  const EDGE: Record<Tone, string> = {
    neutral: "border-l-idle",
    brand: "border-l-brand",
    info: "border-l-info",
    success: "border-l-success",
    warning: "border-l-warning",
    danger: "border-l-danger",
  };
  const toneOf = (n: Item): Tone =>
    n.resolved ? "neutral" : (TONE[n.type] ?? "brand");
  const group = (title: string, list: Item[], dot: string) =>
    list.length > 0 && (
      <section aria-label={title}>
        <h2 className="mb-2 flex items-center gap-2 text-[15px] font-semibold">
          <span
            className={cn("h-2 w-2 rounded-full", dot)}
            aria-hidden="true"
          />{" "}
          {title}
          <span className="rounded bg-surface-2 px-1.5 font-mono text-[11px] font-medium text-muted">
            {list.length}
          </span>
        </h2>
        <ul className="space-y-2.5">
          {list.map((n) => {
            const tone = toneOf(n);
            return (
              <li key={n.id}>
                <article
                  className={cn(
                    "card border-l-[3px] p-3.5 transition-colors",
                    EDGE[tone],
                    picked?.id === n.id && "ring-2 ring-brand/50",
                    n.read && "opacity-80",
                  )}
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="flex flex-wrap items-center gap-2">
                      <Badge tone={tone}>{n.typeLabel}</Badge>
                      {!n.read && (
                        <span className="text-[11px] font-semibold text-brand-ink">
                          ใหม่
                        </span>
                      )}
                    </span>
                    <span className="text-[11.5px] text-muted">
                      {fmtDateTime(n.occurredAt)}
                    </span>
                  </div>
                  <h3 className="mt-1.5 flex items-start gap-2 text-[15px] font-semibold leading-snug">
                    <span
                      className={cn(
                        "mt-0.5 flex h-6 w-6 shrink-0 items-center justify-center rounded ring-1",
                        TILE[tone],
                      )}
                    >
                      <Icon name={iconFor(n.type)} size={14} />
                    </span>
                    {n.title}
                  </h3>
                  {n.body && (
                    <p className="mt-1 text-[13px] text-fg/80">{n.body}</p>
                  )}
                  <div className="mt-2.5 flex flex-wrap justify-end gap-2">
                    <Button
                      variant="secondary"
                      size="sm"
                      onClick={() => setSelectedId(n.id)}
                      aria-pressed={picked?.id === n.id}
                    >
                      ดูรายละเอียด
                    </Button>
                    <Button size="sm" onClick={() => open(n)}>
                      เปิดเอกสาร
                    </Button>
                  </div>
                </article>
              </li>
            );
          })}
        </ul>
      </section>
    );
  return (
    <div className="grid items-start gap-4 xl:grid-cols-[minmax(0,1fr)_21rem]">
      <div className="min-w-0 space-y-5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <p className="text-sm text-muted">
            {unread
              ? `ยังไม่อ่าน ${unread} จาก ${items.length} รายการ`
              : `อ่านแล้วทั้งหมด ${items.length} รายการ`}
          </p>
          {unread > 0 && (
            <Button
              variant="secondary"
              size="sm"
              loading={mark.loading}
              onClick={markAll}
            >
              <Icon name="check" size={14} /> ทำเครื่องหมายว่าอ่านแล้วทั้งหมด
            </Button>
          )}
        </div>
        {group(
          "วันนี้",
          items.filter((i) => i.today),
          "bg-brand",
        )}
        {group(
          "ก่อนหน้านี้",
          items.filter((i) => !i.today),
          "bg-idle",
        )}
      </div>
      {picked && (
        <div className="min-w-0 xl:sticky xl:top-20">
          <Inspector
            eyebrow={picked.typeLabel}
            title={picked.title}
            badge={
              <Badge tone={toneOf(picked)}>
                {picked.resolved ? "จบแล้ว" : picked.read ? "อ่านแล้ว" : "ยังไม่อ่าน"}
              </Badge>
            }
          >
            {picked.body && (
              <p className="text-[13px] text-fg/90">{picked.body}</p>
            )}
            <p className="text-xs text-muted">
              เกิดเมื่อ {fmtDateTime(picked.occurredAt)}
            </p>
            <Button className="w-full" onClick={() => open(picked)}>
              เปิดเอกสารที่เกี่ยวข้อง
            </Button>
            {!picked.read && (
              <Button
                variant="secondary"
                className="w-full"
                loading={mark.loading}
                onClick={async () => {
                  await mark.run({ ids: [picked.id] });
                  router.refresh();
                }}
              >
                ทำเครื่องหมายว่าอ่านแล้ว
              </Button>
            )}
          </Inspector>
        </div>
      )}
    </div>
  );
}
