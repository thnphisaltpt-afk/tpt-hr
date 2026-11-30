import type { Metadata } from "next";
import { Badge } from "@/components/ui/badge";
import { ButtonLink } from "@/components/ui/button";
import { DeleteButton } from "@/components/ui/delete-button";
import { EmptyState } from "@/components/ui/empty-state";
import { PageHeader } from "@/components/ui/page-header";
import { requireActor } from "@/lib/auth/current";
import { fmtDateTime, fmtNumber } from "@/lib/format";
import { listTemplates } from "@/services/requisition-template";

export const metadata: Metadata = { title: "ชุดเบิกประจำ" };

/** Saved requisition templates: own and shared. Created and replaced from the requisition form. */
export default async function RequisitionTemplatesPage() {
  const actor = await requireActor("requisition:create");
  const templates = await listTemplates(actor);
  return (
    <>
      <PageHeader
        title="ชุดเบิกประจำ"
        description="ชุดรายการวัสดุที่เบิกบ่อย เลือกในหน้าสร้างใบเบิกแล้ววัสดุทั้งชุดจะเข้าใบเบิกทันที"
        help="สร้างชุดใหม่: ในหน้าสร้างใบเบิก เลือกวัสดุและจำนวนให้ครบ แล้วกด “บันทึกรายการนี้เป็นชุดเบิก” · แก้ชุดเดิม: เพิ่มชุดลงใบเบิก ปรับรายการ แล้วบันทึกแบบ “แทนที่”"
        actions={
          <ButtonLink href="/requisitions/new">
            สร้างใบเบิก / สร้างชุดใหม่
          </ButtonLink>
        }
      />
      {templates.length === 0 ? (
        <EmptyState
          title="ยังไม่มีชุดเบิก"
          description="ไปที่หน้าสร้างใบเบิก เลือกวัสดุ แล้วกด “บันทึกรายการนี้เป็นชุดเบิก”"
        />
      ) : (
        <div className="grid gap-3 md:grid-cols-2">
          {templates.map((t) => (
            <section key={t.id} className="card p-4">
              <header className="mb-2 flex flex-wrap items-center gap-2">
                <h2 className="text-[15px] font-semibold">{t.name}</h2>
                {t.shared ? (
                  <Badge tone="info">ใช้ร่วมกัน</Badge>
                ) : (
                  <Badge>ของฉัน</Badge>
                )}
                <span className="text-xs text-muted">
                  {t.ownerName} · แก้ล่าสุด {fmtDateTime(t.updatedAt)}
                </span>
                {t.canEdit && (
                  <span className="ml-auto">
                    <DeleteButton
                      endpoint={`/api/requisition-templates/${t.id}`}
                      name={`ชุดเบิก ${t.name}`}
                      description="ลบเฉพาะชุดเบิก ใบเบิกที่เคยสร้างจากชุดนี้ไม่เปลี่ยน"
                    />
                  </span>
                )}
              </header>
              <ul className="space-y-0.5 text-sm">
                {t.items.map((i) => (
                  <li key={i.materialId} className="flex justify-between gap-3">
                    <span className="min-w-0 truncate">
                      <span className="font-mono text-xs text-muted">
                        {i.code}
                      </span>{" "}
                      {i.name}
                    </span>
                    <span className="shrink-0 tabular-nums">
                      {fmtNumber(i.qty)} {i.unit}
                    </span>
                  </li>
                ))}
              </ul>
            </section>
          ))}
        </div>
      )}
    </>
  );
}
