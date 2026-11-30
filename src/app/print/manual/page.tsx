import type { Metadata } from "next";
import { ManualDoc } from "@/components/manual/manual-doc";
import { MANUAL_COMPANY } from "@/components/manual/manual-data";
import { PrintToolbar } from "@/components/ui/print-button";
import { requireActor } from "@/lib/auth/current";

export const metadata: Metadata = { title: "คู่มือการใช้งานระบบ EquipManage" };

/** The full manual on its own, for printing on A4 or saving as PDF (one chapter per page, running footer). */
export default async function PrintManualPage() {
  await requireActor();
  return (
    <div className="mx-auto max-w-[860px] bg-white p-4 print:max-w-none print:p-0">
      <PrintToolbar backHref="/settings/manual" />
      <ManualDoc company={MANUAL_COMPANY} logo="/manual/logo.jpg" />
    </div>
  );
}
