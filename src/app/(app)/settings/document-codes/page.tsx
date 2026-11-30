import type { Metadata } from "next";
import { PageHeader } from "@/components/ui/page-header";
import { requireActor } from "@/lib/auth/current";
import { tzParts } from "@/lib/time";
import { listDocFormats } from "@/services/settings";
import { DocCodeEditor } from "./doc-code-editor";

export const metadata: Metadata = { title: "รหัสเอกสาร" };

export default async function DocumentCodesPage() {
  await requireActor("settings:manage");
  const { year, month } = tzParts(new Date());
  return (
    <>
      <PageHeader
        title="รูปแบบรหัสเอกสาร"
        description="กำหนดคำนำหน้าและรูปแบบเลขที่เอกสาร มีผลกับเอกสารที่สร้างหลังจากนี้ เลขลำดับนับต่อเนื่องและไม่ซ้ำแม้หลายคนสร้างพร้อมกัน"
      />
      <DocCodeEditor rows={await listDocFormats()} year={year} month={month} />
    </>
  );
}
