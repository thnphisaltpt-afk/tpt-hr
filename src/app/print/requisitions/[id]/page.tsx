import type { Metadata } from "next";
import { RequisitionPrint } from "@/components/print/requisition-print";
import { requireActor } from "@/lib/auth/current";

export const metadata: Metadata = { title: "พิมพ์ใบเบิก" };

export default async function PrintRequisitionPage({ params }: { params: Promise<{ id: string }> }) {
  const actor = await requireActor();
  const { id } = await params;
  return <RequisitionPrint actor={actor} id={id} />;
}
