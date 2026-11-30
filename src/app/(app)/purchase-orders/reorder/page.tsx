import type { Metadata } from "next";
import { ButtonLink } from "@/components/ui/button";
import { PageHeader } from "@/components/ui/page-header";
import { requireActor } from "@/lib/auth/current";
import { can } from "@/lib/authz";
import { prisma } from "@/lib/db";
import { reorderSuggestions } from "@/services/reorder";
import { ReorderTable } from "./reorder-table";

export const metadata: Metadata = { title: "สั่งซื้อจากรายการวัสดุใกล้หมด" };

export default async function ReorderPage() {
  const actor = await requireActor("po:read");
  const [lines, suppliers] = await Promise.all([
    reorderSuggestions(),
    prisma.supplier.findMany({
      where: { isActive: true },
      orderBy: { name: "asc" },
      select: { id: true, name: true },
    }),
  ]);
  return (
    <>
      <PageHeader
        title="สั่งซื้อจากรายการวัสดุใกล้หมด"
        description="วัสดุที่เหลือถึงหรือต่ำกว่าขั้นต่ำ พร้อมจำนวนที่ควรสั่ง ราคาครั้งล่าสุด และร้านประจำ · เลือกรายการ แก้จำนวน/ราคา/ร้าน แล้วกดสร้างใบสั่งซื้อ (แยกใบตามร้าน)"
        help="จำนวนที่แนะนำ = เติมให้ถึง 2 เท่าของขั้นต่ำ หักของที่สั่งไว้แล้วแต่ยังไม่ได้รับ · ใบสั่งซื้อที่สร้างเป็นฉบับร่าง ตรวจและแก้ไขได้ก่อนส่งอนุมัติ"
        actions={
          <ButtonLink href="/print/reorder" variant="secondary">
            พิมพ์แบบแจ้งรายการของหมด
          </ButtonLink>
        }
      />
      <ReorderTable
        lines={lines}
        suppliers={suppliers}
        canCreate={can(actor, "po:write")}
      />
    </>
  );
}
