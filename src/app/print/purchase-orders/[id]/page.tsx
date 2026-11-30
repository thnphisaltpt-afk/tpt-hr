import type { Metadata } from "next";
import { PurchaseOrderPrint } from "@/components/print/purchase-order-print";
import { requireActor } from "@/lib/auth/current";

export const metadata: Metadata = { title: "พิมพ์ใบสั่งซื้อ" };

export default async function PrintPurchaseOrderPage({ params }: { params: Promise<{ id: string }> }) {
  const actor = await requireActor("po:read");
  const { id } = await params;
  return <PurchaseOrderPrint actor={actor} id={id} />;
}
