import type { Metadata } from "next";
import Link from "next/link";
import { cn } from "@/components/ui/cn";
import { PageHeader } from "@/components/ui/page-header";
import { requireActor } from "@/lib/auth/current";
import { param, type SearchParams } from "@/lib/search-params";
import {
  isMasterType,
  listMaster,
  MASTER_TYPES,
  type MasterType,
} from "@/services/settings";
import { MasterDataManager } from "./master-data-manager";

export const metadata: Metadata = { title: "ข้อมูลพื้นฐาน" };

export default async function MasterDataPage({
  searchParams,
}: {
  searchParams: Promise<SearchParams>;
}) {
  await requireActor("settings:manage");
  const t = param(await searchParams, "type") ?? "departments";
  const type: MasterType = isMasterType(t) ? t : "departments";
  const rows = await listMaster(type);
  return (
    <>
      <PageHeader
        title="ข้อมูลพื้นฐาน"
        description="รายการที่ใช้เลือกในแบบฟอร์มต่าง ๆ ลบไม่ได้เพราะมีประวัติอ้างอิง ให้ปิดใช้งานแทนเพื่อซ่อนจากการเลือกใหม่"
      />
      <div className="mb-4 flex flex-wrap gap-2">
        {(Object.keys(MASTER_TYPES) as MasterType[]).map((k) => (
          <Link
            key={k}
            href={`/settings/master-data?type=${k}`}
            className={cn(
              "rounded-full border px-3 py-1 text-sm",
              k === type
                ? "border-brand bg-brand/15 text-brand"
                : "border-line text-muted hover:text-fg",
            )}
          >
            {MASTER_TYPES[k].label}
          </Link>
        ))}
      </div>
      <MasterDataManager
        key={type}
        type={type}
        label={MASTER_TYPES[type].label}
        hasActive={MASTER_TYPES[type].hasActive}
        rows={rows.map((r) => ({
          id: r.id,
          code: r.code,
          name: r.name,
          isActive: r.isActive !== false,
          taxId: (r.taxId as string | null) ?? "",
          contactName: (r.contactName as string | null) ?? "",
          phone: (r.phone as string | null) ?? "",
          email: (r.email as string | null) ?? "",
          address: (r.address as string | null) ?? "",
        }))}
      />
      <p className="mt-3 text-xs text-muted">
        ระดับความเร่งด่วนของงานซ่อมและสถานะเอกสารเป็นค่าคงที่ของระบบ เพราะกฎการทำงาน
        (เช่น การตัดสต็อก) ผูกกับค่าเหล่านี้
      </p>
    </>
  );
}
