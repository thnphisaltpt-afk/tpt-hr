import type { Metadata } from "next";
import { PageHeader } from "@/components/ui/page-header";
import { requireActor } from "@/lib/auth/current";
import { prisma } from "@/lib/db";
import { todayInput } from "@/lib/format";
import { masterOptions, materialOptions } from "@/lib/options";
import { PurchaseOrderForm } from "../po-form";

export const metadata: Metadata = { title: "สร้างใบสั่งซื้อ" };

export default async function NewPurchaseOrderPage({
  searchParams,
}: {
  searchParams: Promise<{ copy?: string }>;
}) {
  await requireActor("po:write");
  const { copy } = await searchParams;
  const [opts, materials, src] = await Promise.all([
    masterOptions(),
    materialOptions({ forPurchase: true }),
    copy
      ? prisma.purchaseOrder.findUnique({
          where: { id: copy },
          include: { items: true },
        })
      : null,
  ]);
  // "ทำซ้ำใบนี้": items of materials no longer bought (inactive) are left out; free-text lines are kept.
  const copyFrom = src
    ? {
        supplierId: opts.suppliers.some((s) => s.value === src.supplierId)
          ? src.supplierId
          : "",
        taxAmount: src.taxAmount.toString(),
        shippingCost: src.shippingCost.toString(),
        note: src.note ?? "",
        items: src.items
          .filter(
            (i) =>
              !i.materialId || materials.some((m) => m.value === i.materialId),
          )
          .map((i) => ({
            materialId: i.materialId ?? "",
            description: i.description,
            orderedQty: i.orderedQty.toString(),
            unitName: i.unitName,
            unitPrice: i.unitPrice.toString(),
            discount: i.discount.toString(),
          })),
      }
    : undefined;
  return (
    <>
      <PageHeader
        title={src ? `สร้างใบสั่งซื้อ (ทำซ้ำจาก ${src.docNo})` : "สร้างใบสั่งซื้อ"}
        description={
          src
            ? "คัดลอกร้าน รายการ ราคา ภาษี และค่าขนส่งจากใบเดิมแล้ว ตรวจราคาและจำนวนก่อนบันทึก · วันที่สั่งซื้อเป็นวันนี้"
            : "การสร้างและอนุมัติใบสั่งซื้อยังไม่เพิ่มสต็อก — สต็อกเพิ่มเมื่อรับสินค้าจริงเท่านั้น"
        }
      />
      <PurchaseOrderForm
        suppliers={opts.suppliers}
        materials={materials}
        today={todayInput()}
        copyFrom={copyFrom}
      />
    </>
  );
}
