import type { Metadata } from "next";
import { PageHeader } from "@/components/ui/page-header";
import { requireActor } from "@/lib/auth/current";
import { todayInput } from "@/lib/format";
import { masterOptions } from "@/lib/options";
import { EquipmentForm } from "../equipment-form";

export const metadata: Metadata = { title: "เพิ่มอุปกรณ์" };

export default async function NewEquipmentPage() {
  await requireActor("equipment:write");
  return (
    <>
      <PageHeader
        title="ขึ้นทะเบียนอุปกรณ์"
        description="บันทึกอุปกรณ์หรือเครื่องมือ 1 ชิ้นต่อ 1 รายการ รูปภาพและเอกสารแนบได้หลังบันทึก"
      />
      <EquipmentForm options={await masterOptions()} today={todayInput()} />
    </>
  );
}
