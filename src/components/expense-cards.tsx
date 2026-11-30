import type { Prisma } from "@prisma/client";
import { IconTile, type TileTone } from "@/components/fx/icon-tile";
import { PointerFx } from "@/components/fx/interactive";
import { CountUp } from "@/components/motion";
import { cn } from "@/components/ui/cn";
import { fmtMoney } from "@/lib/format";

interface Summary {
  total: Prisma.Decimal;
  received: { amount: Prisma.Decimal; receiptCount: number };
  maintenance: { amount: Prisma.Decimal; orderCount: number };
  fuel: { amount: Prisma.Decimal; billCount: number };
  job: { amount: Prisma.Decimal; billCount: number };
  pending: { amount: Prisma.Decimal; count: number };
}

/**
 * The four summary figures of SRS 12.3, each with the rule it is computed by (SRS 12.4 requires the basis
 * to be stated). Shared by the expense page and its printed version.
 */
export function ExpenseCards({ s, monthLabel, variant = "screen" }: { s: Summary; monthLabel: string; variant?: "screen" | "print" }) {
  const print = variant === "print";
  const cards = [
    { k: "A", title: `ค่าใช้จ่ายรวมของเดือน ${monthLabel}`, value: s.total, sub: "จัดซื้อที่รับสินค้าแล้ว + ค่าซ่อมบำรุง + ค่าสิ้นเปลือง + ค่าใช้จ่ายงาน (ไม่รวมใบสั่งซื้อรอรับ)", accent: true, icon: "expense", tone: "brand" as TileTone },
    { k: "B", title: "จัดซื้อรับสินค้าแล้ว", value: s.received.amount, sub: `${s.received.receiptCount} ครั้ง · คิดจากมูลค่าที่รับจริงตามวันที่รับสินค้า รวมภาษี/ค่าขนส่งที่ปันส่วน`, icon: "purchase", tone: "info" as TileTone },
    { k: "C", title: "ค่าซ่อมบำรุง", value: s.maintenance.amount, sub: `${s.maintenance.orderCount} งาน · งานที่ซ่อมเสร็จหรือซ่อมไม่ได้ ตามวันที่ปิดงาน`, icon: "maintenance", tone: "warning" as TileTone },
    { k: "E", title: "ค่าสิ้นเปลือง (น้ำมันรถ)", value: s.fuel.amount, sub: `${s.fuel.billCount} บิล · ตามวันที่เติมน้ำมันในบิล`, icon: "fuel", tone: "success" as TileTone },
    { k: "F", title: "ค่าใช้จ่ายงาน (สำรองจ่าย/ซื้อฉุกเฉิน)", value: s.job.amount, sub: `${s.job.billCount} บิล · บิลที่บันทึกในใบเบิก ตามวันที่จ่าย`, icon: "job", tone: "steel" as TileTone },
    { k: "D", title: "ใบสั่งซื้อรอรับสินค้า", value: s.pending.amount, sub: `${s.pending.count} ใบ · มูลค่าคงค้าง ณ ปัจจุบัน (ไม่นับเป็นค่าใช้จ่าย)`, icon: "clock", tone: "info" as TileTone },
  ];
  if (!print) {
    // Screen: a bento — the month total is the large tile, its four parts fill around it, pending orders run below.
    return (
      <PointerFx>
        <div className="bento grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
          {cards.map((c, i) => (
            <div
              key={c.k}
              style={{ "--i": i } as React.CSSProperties}
              data-tilt={c.accent ? "2.5" : "6"}
              className={cn(
                "card spot tilt group relative overflow-hidden",
                c.accent ? "flex flex-col border-brand/40 bg-gradient-to-br from-panel via-panel to-brand-soft p-6 sm:col-span-2 xl:row-span-2" : "p-4",
                // Pending orders are not part of the month total: a full-width strip under the bento.
                c.k === "D" && "sm:col-span-2 xl:col-span-4",
              )}
            >
              {c.accent && <span className="bg-blueprint pointer-events-none absolute inset-y-0 right-0 w-1/2" aria-hidden="true" />}
              {c.accent && <span className="absolute inset-y-0 left-0 w-[3px] bg-brand" aria-hidden="true" />}
              <div className="relative flex items-start justify-between gap-3">
                <p className="flex items-start gap-2 text-[13px] font-medium leading-snug text-muted">
                  <span className={cn("mt-px rounded px-1.5 font-mono text-[10.5px] font-semibold leading-4", c.accent ? "bg-brand text-white" : "bg-surface-2 text-fg/70")}>{c.k}</span>
                  {c.title}
                </p>
                <IconTile icon={c.icon} tone={c.tone} size={c.accent ? 52 : 38} />
              </div>
              <p className={cn("relative font-bold leading-none tracking-tight", c.accent ? "mt-auto pt-6 text-[44px] text-brand" : "mt-2 text-[24px] text-fg")}>
                <CountUp value={Number(c.value)} format="money" className="[font-variant-numeric:normal]" /> <span className="text-sm font-medium text-muted">บาท</span>
              </p>
              <p className="relative mt-2 text-xs leading-relaxed text-muted">{c.sub}</p>
            </div>
          ))}
        </div>
      </PointerFx>
    );
  }
  return (
    <div className={cn("grid gap-3", print ? "mb-4 grid-cols-3" : "grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-3")}>
      {cards.map((c) =>
        print ? (
          <div key={c.k} className={cn("break-inside-avoid border p-2.5", c.accent ? "border-2 border-black" : "border-gray-500")}>
            <p className="text-[11px] font-semibold">
              {c.k}. {c.title}
            </p>
            <p className="mt-0.5 text-[16px] font-bold tabular-nums">
              {fmtMoney(c.value)} <span className="text-[10px] font-normal">บาท</span>
            </p>
            <p className="mt-0.5 text-[10px] leading-snug text-gray-700">{c.sub}</p>
          </div>
        ) : (
          <div key={c.k} className={cn("card relative overflow-hidden p-4", c.accent && "border-brand/40 bg-gradient-to-br from-panel to-brand-soft")}>
            {c.accent && <span className="absolute inset-y-0 left-0 w-[3px] bg-brand" aria-hidden="true" />}
            <p className="flex items-start gap-2 text-[13px] font-medium leading-snug text-muted">
              <span className={cn("mt-px rounded px-1.5 font-mono text-[10.5px] font-semibold leading-4", c.accent ? "bg-brand text-white" : "bg-surface-2 text-fg/70")}>{c.k}</span>
              {c.title}
            </p>
            <p className={cn("mt-2 text-[24px] font-bold leading-none tracking-tight", c.accent ? "text-brand" : "text-fg")}>
              {fmtMoney(c.value)} <span className="text-sm font-medium text-muted">บาท</span>
            </p>
            <p className="mt-2 text-xs leading-relaxed text-muted">{c.sub}</p>
          </div>
        ),
      )}
    </div>
  );
}
