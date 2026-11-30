import type { Metadata } from "next";
import { PurchaseOrderPrint } from "@/components/print/purchase-order-print";
import { RequisitionPrint } from "@/components/print/requisition-print";
import { PrintPageStyle } from "@/components/print-document";
import { PrintToolbar } from "@/components/ui/print-button";
import { requireActor } from "@/lib/auth/current";
import { can } from "@/lib/authz";
import { param, type SearchParams } from "@/lib/search-params";

export const metadata: Metadata = { title: "พิมพ์หลายใบ" };

const KINDS = {
  requisitions: { back: "/requisitions/print-many", label: "ใบเบิก" },
  "purchase-orders": { back: "/purchase-orders/print-many", label: "ใบสั่งซื้อ" },
} as const;

/** C9: the printouts of the ticked documents one after another, each on its own A4 page. */
export default async function BatchPrintPage({ searchParams }: { searchParams: Promise<SearchParams> }) {
  const actor = await requireActor();
  const sp = await searchParams;
  const kind = (param(sp, "kind") ?? "requisitions") as keyof typeof KINDS;
  const def = KINDS[kind] ?? KINDS.requisitions;
  const ids = [...new Set((param(sp, "ids") ?? "").split(",").filter(Boolean))].slice(0, 50);
  const allowed = kind === "purchase-orders" ? can(actor, "po:read") : true;
  return (
    <div className="min-h-screen bg-surface px-4 py-6 print:bg-white print:p-0">
      <PrintPageStyle footer={`พิมพ์หลายใบ · ${def.label} ${ids.length} ใบ`} />
      <div className="mx-auto max-w-[210mm]">
        <div className="no-print mb-2 text-sm text-muted">
          พิมพ์{def.label} {ids.length} ใบ · แต่ละใบขึ้นหน้าใหม่
        </div>
        <PrintToolbar backHref={def.back} />
        {!allowed || !ids.length ? (
          <p className="rounded-md bg-white p-8 text-black">{allowed ? "ไม่ได้เลือกเอกสาร" : "ไม่มีสิทธิ์พิมพ์เอกสารนี้"}</p>
        ) : (
          ids.map((id) =>
            kind === "purchase-orders" ? (
              <PurchaseOrderPrint key={id} actor={actor} id={id} batch />
            ) : (
              <RequisitionPrint key={id} actor={actor} id={id} batch />
            ),
          )
        )}
      </div>
    </div>
  );
}
