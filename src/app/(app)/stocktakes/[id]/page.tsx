import { BackdatedBadge } from "@/components/ui/backdated-badge";
import { backdatedDay } from "@/lib/backdated";
import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { ActionMenu } from "@/components/ui/action-dialog";
import { StatusBadge } from "@/components/ui/badge";
import { InfoTip } from "@/components/ui/info-tip";
import {
  DetailBody,
  DetailHeader,
  MetaList,
  Section,
  SideCard,
} from "@/components/ui/page-header";
import { Stepper, WORKFLOWS } from "@/components/ui/stepper";
import { StatusTimeline } from "@/components/ui/timeline";
import { requireActor } from "@/lib/auth/current";
import { selfApprovalAllowed } from "@/lib/self-approval";
import { can } from "@/lib/authz";
import { AppError } from "@/lib/errors";
import { fmtDateTime, fmtDay } from "@/lib/format";
import { EQUIPMENT_STATUS, STOCKTAKE_STATUS } from "@/lib/status-labels";
import { getStocktakeDetail } from "@/services/stocktake";
import { CountSheet } from "./count-sheet";
import { CountExcel } from "./count-excel";

export const metadata: Metadata = { title: "รายละเอียดใบตรวจนับ" };

export default async function StocktakeDetailPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const actor = await requireActor("stocktake:read");
  const { id } = await params;
  const s = await getStocktakeDetail(id).catch((e) => {
    if (e instanceof AppError && e.status === 404) notFound();
    throw e;
  });
  const n = (uid: string | null) => (uid ? (s.name.get(uid) ?? "-") : "-");
  const isEq = s.kind === "EQUIPMENT";
  const canApprove =
    s.status === "SUBMITTED" &&
    can(actor, "stocktake:approve") &&
    (s.counterId !== actor.id || (await selfApprovalAllowed()));
  const missing = isEq ? s.items.filter((i) => i.variance?.isNegative()) : [];
  const withVariance = s.items.filter(
    (i) => i.variance && !i.variance.isZero(),
  ).length;
  const counted = s.items.filter((i) => i.countedQty !== null).length;

  return (
    <>
      <DetailHeader
        printHref={`/print/stocktakes/${s.id}`}
        title={s.docNo}
        subtitle={`ตรวจนับ${isEq ? "อุปกรณ์" : "วัสดุ"} · ${s.location ? `${s.location.code} ${s.location.name}` : "ทุกสถานที่"}`}
        status={
          <span className="flex flex-wrap items-center gap-1.5">
            <StatusBadge map={STOCKTAKE_STATUS} value={s.status} />
            <BackdatedBadge
              show={backdatedDay(s.countDate, s.createdAt)}
              at={s.countDate}
              keyedAt={s.createdAt}
            />
          </span>
        }
        stepper={
          <Stepper
            steps={WORKFLOWS.stocktake}
            status={s.status}
            stoppedLabel={STOCKTAKE_STATUS[s.status]?.label}
          />
        }
        actions={
          canApprove && (
            <ActionMenu
              items={[
                {
                  kind: "action",
                  primary: true,
                  spec: {
                    label: "อนุมัติผลตรวจนับ",
                    endpoint: `/api/stocktakes/${s.id}/approve`,
                    text: "note",
                    description: isEq
                      ? "บันทึกผลการตรวจนับ สถานะอุปกรณ์ที่ไม่พบจะไม่เปลี่ยนอัตโนมัติ ให้เจ้าหน้าที่ทะเบียนตรวจสอบเอง"
                      : `ระบบจะปรับยอดสต็อก ${withVariance} รายการตามผลต่าง (บันทึกเป็นธุรกรรม “ปรับยอด”)`,
                  },
                },
                {
                  kind: "action",
                  spec: {
                    label: "ไม่อนุมัติ",
                    endpoint: `/api/stocktakes/${s.id}/reject`,
                    text: "reason",
                    danger: true,
                  },
                },
              ]}
            />
          )
        }
      />
      <DetailBody
        main={
          <>
            <Section
              index={1}
              title="รายการตรวจนับ"
              count={s.items.length}
              flush
              aside={
                <InfoTip>
                  บันทึกผลนับยังไม่เปลี่ยนยอดสต็อก ยอดจะปรับตามผลต่างเมื่อผู้มีสิทธิ์อนุมัติเท่านั้น
                  และต้องระบุสาเหตุทุกรายการที่มีผลต่าง
                </InfoTip>
              }
            >
              <CountExcel id={s.id} editable={s.status === "COUNTING" && can(actor, "stocktake:count")} />
              <CountSheet
                id={s.id}
                kind={s.kind}
                editable={
                  s.status === "COUNTING" && can(actor, "stocktake:count")
                }
                items={s.items.map((i) => ({
                  id: i.id,
                  code: i.material?.code ?? i.equipment?.code ?? "",
                  name: i.material?.name ?? i.equipment?.name ?? "",
                  unit: i.material?.unit.name ?? "",
                  systemQty: i.systemQty.toString(),
                  countedQty: i.countedQty?.toString() ?? null,
                  reason: i.varianceReason,
                  packs: i.material?.packUnits.map((p) => ({ name: p.name, factor: Number(p.factor) })) ?? [],
                }))}
              />
            </Section>
            {isEq && missing.length > 0 && (
              <Section
                index={2}
                title="อุปกรณ์ที่ไม่พบ — ต้องติดตาม"
                count={missing.length}
              >
                <ul className="space-y-2 text-sm">
                  {missing.map((i) => (
                    <li
                      key={i.id}
                      className="flex flex-wrap items-center gap-2"
                    >
                      <Link
                        href={`/equipment/${i.equipmentId}`}
                        className="font-mono font-medium text-brand hover:underline"
                      >
                        {i.equipment?.code}
                      </Link>
                      {i.equipment?.name}
                      {i.equipment && (
                        <StatusBadge
                          map={EQUIPMENT_STATUS}
                          value={i.equipment.status}
                        />
                      )}
                      {i.varianceReason && (
                        <span className="text-muted">— {i.varianceReason}</span>
                      )}
                    </li>
                  ))}
                </ul>
              </Section>
            )}
          </>
        }
        aside={
          <>
            <SideCard title="สรุป">
              <MetaList
                items={[
                  { label: "นับแล้ว", value: `${counted} / ${s.items.length}` },
                  {
                    label: "มีผลต่าง",
                    value: withVariance ? (
                      <span className="text-warning">
                        {withVariance} รายการ
                      </span>
                    ) : (
                      "ไม่มี"
                    ),
                  },
                ]}
              />
            </SideCard>
            <SideCard title="ข้อมูลเอกสาร">
              <MetaList
                items={[
                  { label: "วันที่ตรวจนับ", value: fmtDay(s.countDate) },
                  { label: "ผู้ตรวจนับ", value: n(s.counterId) },
                  { label: "ผู้อนุมัติ", value: n(s.approverId) },
                  { label: "วันที่อนุมัติ", value: fmtDateTime(s.approvedAt) },
                  ...(s.note ? [{ label: "หมายเหตุ", value: s.note }] : []),
                ]}
              />
            </SideCard>
            <SideCard title="ประวัติสถานะ">
              <StatusTimeline
                items={s.history}
                map={STOCKTAKE_STATUS}
                name={n}
              />
            </SideCard>
          </>
        }
      />
    </>
  );
}
