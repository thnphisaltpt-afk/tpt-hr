import type { Metadata } from "next";
import { ImportPanel } from "@/components/import-panel";
import { PageHeader } from "@/components/ui/page-header";
import { requireActor } from "@/lib/auth/current";
import { IMPORT_KINDS } from "@/services/import";

export const metadata: Metadata = { title: "นำเข้าจาก Excel" };

export default async function ImportPage() {
  await requireActor("equipment:write");
  const def = IMPORT_KINDS["equipment"];
  return (
    <>
      <PageHeader
        title={`นำเข้า${def.title}จาก Excel`}
        description="ดาวน์โหลดแบบฟอร์ม กรอกใน Excel แล้วอัปโหลดกลับ ระบบตรวจทุกแถวให้ก่อนบันทึก"
      />
      <ImportPanel
        kind="equipment"
        title={def.title}
        match={def.match}
        columns={def.cols.map((c) => ({
          header: c.header,
          required: c.required,
          hint: c.hint,
        }))}
        backHref="/equipment"
      />
    </>
  );
}
