import type { Metadata } from "next";
import { WarningLetter } from "@/components/hr/warning-letter";
import { PrintToolbar } from "@/components/ui/print-button";
import { requireActor } from "@/lib/auth/current";
import { prisma } from "@/lib/db";
import { getWarning } from "@/services/warning";

export const metadata: Metadata = { title: "พิมพ์หนังสือตักเตือน" };

export default async function PrintWarning({ params }: { params: Promise<{ id: string }> }) {
  const actor = await requireActor();
  const { id } = await params;
  const [w, company] = await Promise.all([getWarning(actor, id), prisma.companySetting.findUnique({ where: { id: 1 } })]);
  return (
    <main className="min-h-screen bg-white">
      <PrintToolbar backHref={`/warnings/${id}`} />
      <style>{`@page { size: A4; margin: 15mm; }`}</style>
      <WarningLetter w={w} company={company?.name ?? "บริษัท"} />
    </main>
  );
}
