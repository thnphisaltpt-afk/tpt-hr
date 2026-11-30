import type { Metadata } from "next";
import Link from "next/link";
import { Badge } from "@/components/ui/badge";
import { cn } from "@/components/ui/cn";
import { DeleteButton } from "@/components/ui/delete-button";
import { FilterBar, FilterInput } from "@/components/ui/filter-bar";
import { Notice, PageHeader } from "@/components/ui/page-header";
import { requireActor } from "@/lib/auth/current";
import { can } from "@/lib/authz";
import { prisma } from "@/lib/db";
import { fmtNumber } from "@/lib/format";
import { param, type SearchParams } from "@/lib/search-params";

export const metadata: Metadata = { title: "ลบข้อมูล" };

const TYPES = {
  equipment: { label: "อุปกรณ์", permission: "equipment:retire" },
  materials: { label: "วัสดุ", permission: "material:write" },
  vehicles: { label: "รถยนต์", permission: "vehicle:manage" },
} as const;
type Type = keyof typeof TYPES;

interface Row {
  id: string;
  code: string;
  name: string;
  detail: string;
  active: boolean;
  href: string;
}

/**
 * One place to delete equipment, materials and vehicles. Every delete goes through the module's own
 * service: records with history are retired/deactivated instead, so documents and the stock ledger stay intact.
 */
export default async function DataCleanupPage({
  searchParams,
}: {
  searchParams: Promise<SearchParams>;
}) {
  const actor = await requireActor("settings:manage");
  const sp = await searchParams;
  const t = param(sp, "type");
  const type: Type = t && Object.hasOwn(TYPES, t) ? (t as Type) : "equipment";
  const q = param(sp, "q")?.trim();
  const like = q ? { contains: q, mode: "insensitive" as const } : undefined;
  const allowed = can(actor, TYPES[type].permission);

  let rows: Row[] = [];
  if (type === "equipment") {
    const list = await prisma.equipment.findMany({
      where: like ? { OR: [{ code: like }, { name: like }] } : {},
      orderBy: { code: "asc" },
      take: 200,
      include: { category: { select: { name: true } } },
    });
    rows = list.map((e) => ({
      id: e.id,
      code: e.code,
      name: e.name,
      detail: e.category?.name ?? "",
      active: e.status !== "RETIRED",
      href: `/equipment/${e.id}`,
    }));
  } else if (type === "materials") {
    const list = await prisma.material.findMany({
      where: like ? { OR: [{ code: like }, { name: like }] } : {},
      orderBy: { code: "asc" },
      take: 200,
      include: { unit: { select: { name: true } } },
    });
    rows = list.map((m) => ({
      id: m.id,
      code: m.code,
      name: m.name,
      detail: `คงเหลือ ${fmtNumber(m.quantityOnHand)} ${m.unit.name}`,
      active: m.status === "ACTIVE",
      href: `/materials/${m.id}`,
    }));
  } else {
    const list = await prisma.vehicle.findMany({
      where: like
        ? { OR: [{ plateNo: like }, { brand: like }, { model: like }] }
        : {},
      orderBy: { plateNo: "asc" },
      take: 200,
    });
    rows = list.map((v) => ({
      id: v.id,
      code: v.plateNo,
      name: [v.brand, v.model].filter(Boolean).join(" ") || "-",
      detail: v.vehicleType ?? "",
      active: v.isActive,
      href: `/vehicles/${v.id}`,
    }));
  }
  const endpoint = (id: string) =>
    type === "equipment"
      ? `/api/equipment/${id}`
      : type === "materials"
        ? `/api/materials/${id}`
        : `/api/vehicles/${id}`;

  return (
    <>
      <PageHeader
        title="ลบข้อมูล"
        description="ลบอุปกรณ์ วัสดุ และรถยนต์ที่ไม่ต้องการแล้ว"
      />
      <Notice tone="info">
        รายการที่ยังไม่เคยใช้ในเอกสารใด ๆ จะถูกลบออกถาวร ส่วนรายการที่มีประวัติ (เคยยืม ซ่อม
        เบิก รับเข้า ตรวจนับ หรือเบิกรถ) ระบบจะเปลี่ยนเป็น “เลิกใช้งาน” แทน
        เพื่อให้เอกสารและยอดสต็อกย้อนหลังถูกต้อง ทุกการลบถูกบันทึกในประวัติการดำเนินการ
      </Notice>
      <div className="my-4 flex flex-wrap gap-2">
        {(Object.keys(TYPES) as Type[]).map((k) => (
          <Link
            key={k}
            href={`/settings/data-cleanup?type=${k}`}
            className={cn(
              "rounded-full border px-3 py-1 text-sm",
              k === type
                ? "border-brand bg-brand/15 text-brand"
                : "border-line text-muted hover:text-fg",
            )}
          >
            {TYPES[k].label}
          </Link>
        ))}
      </div>
      <FilterBar basePath={`/settings/data-cleanup?type=${type}`}>
        <input type="hidden" name="type" value={type} />
        <FilterInput
          label={`ค้นหา${TYPES[type].label}`}
          name="q"
          defaultValue={q}
          placeholder="รหัส ชื่อ หรือทะเบียน"
        />
      </FilterBar>
      {!allowed && (
        <Notice tone="warning">บัญชีของคุณไม่มีสิทธิ์ลบ{TYPES[type].label}</Notice>
      )}
      <div className="card overflow-x-auto">
        <table className="w-full text-sm">
          <thead className="border-b border-line bg-surface text-xs text-muted">
            <tr>
              <th className="px-3 py-2 text-left font-medium">
                {type === "vehicles" ? "ทะเบียน" : "รหัส"}
              </th>
              <th className="px-3 py-2 text-left font-medium">ชื่อ</th>
              <th className="hidden px-3 py-2 text-left font-medium md:table-cell">
                รายละเอียด
              </th>
              <th className="px-3 py-2 text-left font-medium">สถานะ</th>
              <th className="px-3 py-2" />
            </tr>
          </thead>
          <tbody>
            {rows.map((r) => (
              <tr
                key={r.id}
                className={cn(
                  "border-b border-line/60 last:border-0",
                  !r.active && "opacity-60",
                )}
              >
                <td className="whitespace-nowrap px-3 py-2 font-mono text-xs">
                  <Link href={r.href} className="text-brand hover:underline">
                    {r.code}
                  </Link>
                </td>
                <td className="px-3 py-2">{r.name}</td>
                <td className="hidden px-3 py-2 text-xs text-muted md:table-cell">
                  {r.detail || "-"}
                </td>
                <td className="px-3 py-2">
                  {r.active ? (
                    <Badge tone="success">ใช้งาน</Badge>
                  ) : (
                    <Badge>เลิกใช้งาน</Badge>
                  )}
                </td>
                <td className="px-3 py-2">
                  {/* left-aligned cell: the dialog inherits text alignment */}
                  <div className="flex justify-end">
                    {allowed && (
                      <DeleteButton
                        endpoint={endpoint(r.id)}
                        name={`${TYPES[type].label} ${r.code}`}
                        reason={type !== "vehicles"}
                      />
                    )}
                  </div>
                </td>
              </tr>
            ))}
            {rows.length === 0 && (
              <tr>
                <td colSpan={5} className="px-3 py-8 text-center text-muted">
                  {q ? "ไม่พบรายการที่ค้นหา" : `ยังไม่มีข้อมูล${TYPES[type].label}`}
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>
      {rows.length === 200 && (
        <p className="mt-2 text-xs text-muted">
          แสดง 200 รายการแรก ใช้ช่องค้นหาเพื่อหารายการอื่น
        </p>
      )}
    </>
  );
}
