import type { Metadata } from "next";
import { notFound, redirect } from "next/navigation";
import { PageHeader } from "@/components/ui/page-header";
import { requireActor } from "@/lib/auth/current";
import { prisma } from "@/lib/db";
import { dateInput, todayInput } from "@/lib/format";
import { masterOptions, materialOptions } from "@/lib/options";
import { PurchaseOrderForm } from "../../po-form";

export const metadata: Metadata = { title: "แก้ไขใบสั่งซื้อ" };

export default async function EditPurchaseOrderPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  await requireActor("po:write");
  const { id } = await params;
  const po = await prisma.purchaseOrder.findUnique({
    where: { id },
    include: { items: { orderBy: { id: "asc" } } },
  });
  if (!po) notFound();
  if (po.status !== "DRAFT" && po.status !== "PENDING_APPROVAL")
    redirect(`/purchase-orders/${id}`);
  const [opts, materials] = await Promise.all([
    masterOptions(),
    materialOptions({ forPurchase: true }),
  ]);
  return (
    <>
      <PageHeader
        title={`แก้ไข ${po.docNo}`}
        description="แก้ไขได้จนกว่าจะได้รับอนุมัติ"
      />
      <PurchaseOrderForm
        suppliers={opts.suppliers}
        materials={materials}
        today={todayInput()}
        initial={{
          id: po.id,
          status: po.status,
          supplierId: po.supplierId,
          orderDate: dateInput(po.orderDate)!,
          expectedAt: dateInput(po.expectedAt) ?? "",
          taxAmount: po.taxAmount.toString(),
          shippingCost: po.shippingCost.toString(),
          note: po.note ?? "",
          items: po.items.map((i) => ({
            materialId: i.materialId ?? "",
            description: i.description,
            orderedQty: i.orderedQty.toString(),
            unitName: i.unitName,
            unitPrice: i.unitPrice.toString(),
            discount: i.discount.toString(),
          })),
        }}
      />
    </>
  );
}
