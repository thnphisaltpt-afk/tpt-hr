import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { CountUp } from "@/components/motion";
import { Badge, StatusBadge } from "@/components/ui/badge";
import { cn } from "@/components/ui/cn";
import { EmptyState } from "@/components/ui/empty-state";
import { Icon } from "@/components/ui/icon";
import {
  DetailBody,
  DetailHeader,
  MetaList,
  Notice,
  Section,
  SideCard,
} from "@/components/ui/page-header";
import { requireActor } from "@/lib/auth/current";
import { can } from "@/lib/authz";
import {
  dateInput,
  fmtDate,
  fmtDateTime,
  fmtDay,
  fmtMoney,
  fmtNumber,
  todayInput,
} from "@/lib/format";
import { AppError } from "@/lib/errors";
import {
  JOB_STATUS,
  MAINTENANCE_STATUS,
  REQUISITION_STATUS,
  VEHICLE_TRIP_STATUS,
  type Tone,
} from "@/lib/status-labels";
import { getJobSummary } from "@/services/job";
import { EXPENSE_KIND_LABEL } from "@/services/requisition-expense";
import { JobDialog } from "../job-dialog";
import { JobActions, RemoveFromJob } from "./job-actions";

export const metadata: Metadata = { title: "สรุปงาน" };

const KIND_TONE: Record<string, Tone> = {
  ADVANCE: "info",
  EMERGENCY: "warning",
};
const th =
  "px-3 py-2.5 text-left text-[12px] font-semibold text-muted first:pl-5 last:pr-5";
const td = "px-3 py-2.5 align-middle first:pl-5 last:pr-5";

/** One job, every requisition it drew on, and the whole cost in one set of figures. */
export default async function JobPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const actor = await requireActor("requisition:read_all");
  const { id } = await params;
  const s = await getJobSummary(actor, id).catch((e) => {
    if (e instanceof AppError && e.status === 404) notFound();
    throw e;
  });
  const { job, total } = s;
  const manage = can(actor, "requisition:approve");
  const open = job.status === "OPEN";
  const materialsNet = total.materials.minus(total.returned);

  const tiles = [
    {
      label: "ค่าใช้จ่ายรวมของงาน",
      value: total.total,
      hint: `จาก ${s.requisitions.length} ใบเบิก${s.trips.length ? ` · ${s.trips.length} ใบเบิกรถ` : ""}`,
      hero: true,
    },
    {
      label: "วัสดุสุทธิ",
      value: materialsNet,
      hint: total.returned.isZero()
        ? "วัสดุที่จ่ายออกจากคลัง"
        : `จ่าย ${fmtMoney(total.materials)} − คืน ${fmtMoney(total.returned)}`,
    },
    {
      label: "สำรองจ่าย",
      value: total.advance,
      hint: `${s.bills.filter((b) => b.kind === "ADVANCE").length} บิล`,
    },
    {
      label: "ซื้อฉุกเฉิน",
      value: total.emergency,
      hint: `${s.bills.filter((b) => b.kind === "EMERGENCY").length} บิล`,
    },
    {
      label: "ค่าน้ำมัน / ค่าใช้จ่ายรถ",
      value: total.fuel,
      hint: s.trips.length
        ? `${s.trips.length} เที่ยว${s.fuels.length ? ` · บิลน้ำมัน ${s.fuels.length} ใบ` : ""}`
        : "ยังไม่มีใบเบิกรถ",
    },
    {
      label: "ค่าซ่อม",
      value: total.repair,
      hint: s.repairs.length
        ? `${s.repairs.length} ใบแจ้งซ่อม`
        : "ยังไม่มีงานซ่อมในงานนี้",
    },
  ];

  return (
    <>
      <DetailHeader
        printHref={`/print/jobs/${job.id}`}
        title={job.docNo}
        subtitle={job.name}
        status={<StatusBadge map={JOB_STATUS} value={job.status} />}
        actions={
          <>
            {manage && (
              <JobDialog
                today={todayInput()}
                job={{
                  id: job.id,
                  name: job.name,
                  location: job.location ?? "",
                  customer: job.customer ?? "",
                  description: job.description ?? "",
                  startDate: dateInput(job.startDate) ?? "",
                  endDate: dateInput(job.endDate) ?? "",
                }}
              />
            )}
            <JobActions
              id={job.id}
              docNo={job.docNo}
              status={job.status}
              canManage={manage}
              canCreateReq={can(actor, "requisition:create")}
              canCreateTrip={can(actor, "vehicle:use")}
            />
          </>
        }
        alert={
          !open ? (
            <Notice tone="info">
              ปิดงานเมื่อ {fmtDateTime(job.closedAt)} โดย {s.closedByName ?? "-"} ·
              เพิ่มใบเบิกหรือใบเบิกรถเข้างานไม่ได้จนกว่าจะเปิดงานอีกครั้ง
            </Notice>
          ) : undefined
        }
      />

      <div className="bento mb-5 grid grid-cols-2 gap-4 lg:grid-cols-3 xl:grid-cols-6">
        {tiles.map((t, i) => (
          <div
            key={t.label}
            style={{ "--i": i } as React.CSSProperties}
            className={cn(
              "card relative overflow-hidden p-4 sm:p-5",
              t.hero && "col-span-2 lg:col-span-1",
            )}
          >
            {t.hero && (
              <span
                className="absolute inset-y-0 left-0 w-[3px] bg-brand"
                aria-hidden="true"
              />
            )}
            <p className="text-[13px] font-medium text-muted">{t.label}</p>
            <p
              className={cn(
                "mt-1.5 font-bold leading-none tracking-tight",
                t.hero
                  ? "text-[30px] text-brand sm:text-[34px]"
                  : "text-[24px] text-fg",
              )}
            >
              <CountUp
                value={Number(t.value)}
                format="money"
                className="[font-variant-numeric:normal]"
              />
              <span className="ml-1.5 text-xs font-medium text-muted">บาท</span>
            </p>
            <p className="mt-2 text-xs text-muted">{t.hint}</p>
          </div>
        ))}
      </div>

      <DetailBody
        main={
          <>
            <Section
              index={1}
              title="ใบเบิกในงานนี้"
              count={s.requisitions.length}
              flush
            >
              {s.requisitions.length === 0 ? (
                <EmptyState
                  icon="requisition"
                  title="ยังไม่มีใบเบิกในงานนี้"
                  description={
                    open
                      ? "กด “สร้างใบเบิกในงานนี้” หรือ “เพิ่มใบเบิกที่มีอยู่” ด้านบน — ผู้ขอเบิกเลือกงานนี้เองได้ตอนสร้างใบเบิก"
                      : "งานปิดแล้ว"
                  }
                />
              ) : (
                <div className="scroll-thin overflow-x-auto">
                  <table className="w-full min-w-[40rem] text-sm">
                    <thead>
                      <tr className="border-b border-line bg-surface">
                        <th className={th}>ครั้งที่ / วันที่</th>
                        <th className={th}>ใบเบิก</th>
                        <th className={cn(th, "text-right")}>วัสดุ</th>
                        <th className={cn(th, "text-right")}>คืน</th>
                        <th className={cn(th, "text-right")}>สำรองจ่าย</th>
                        <th className={cn(th, "text-right")}>ซื้อฉุกเฉิน</th>
                        <th className={cn(th, "text-right")}>รวม</th>
                        {manage && <th className={th} aria-label="จัดการ" />}
                      </tr>
                    </thead>
                    <tbody>
                      {s.requisitions.map((r, i) => {
                        const dead =
                          r.status === "CANCELLED" || r.status === "REJECTED";
                        return (
                          <tr
                            key={r.id}
                            className={cn(
                              "dt-row border-b border-line/70 hover:bg-brand-soft/60",
                              dead && "opacity-60",
                            )}
                          >
                            <td className={cn(td, "whitespace-nowrap")}>
                              <span className="font-mono text-xs text-muted">
                                #{i + 1}
                              </span>
                              <span className="block text-[13px]">
                                {fmtDate(r.requestedAt)}
                              </span>
                            </td>
                            <td className={cn(td, "min-w-[12rem]")}>
                              <Link
                                href={`/requisitions/${r.id}`}
                                className="font-mono text-brand hover:underline"
                              >
                                {r.docNo}
                              </Link>{" "}
                              <StatusBadge
                                map={REQUISITION_STATUS}
                                value={r.status}
                              />
                              <span className="mt-0.5 block truncate text-xs text-muted">
                                {r.purpose} · {r.requesterName}
                              </span>
                            </td>
                            <Money v={r.cost.materials} />
                            <Money v={r.cost.returned} minus />
                            <Money v={r.cost.advance} />
                            <Money v={r.cost.emergency} />
                            <td
                              className={cn(
                                td,
                                "whitespace-nowrap text-right font-semibold tabular-nums",
                              )}
                            >
                              {fmtMoney(r.cost.total)}
                            </td>
                            {manage && (
                              <td className={cn(td, "text-right")}>
                                {open && (
                                  <RemoveFromJob
                                    endpoint={`/api/requisitions/${r.id}/job`}
                                    docNo={r.docNo}
                                  />
                                )}
                              </td>
                            )}
                          </tr>
                        );
                      })}
                    </tbody>
                    <tfoot>
                      <tr className="bg-brand-soft/60 font-semibold">
                        <td className={td} colSpan={2}>
                          รวมใบเบิก
                        </td>
                        <Money v={total.materials} />
                        <Money v={total.returned} minus />
                        <Money v={total.advance} />
                        <Money v={total.emergency} />
                        <td
                          className={cn(
                            td,
                            "whitespace-nowrap text-right text-base text-brand tabular-nums",
                          )}
                        >
                          {fmtMoney(
                            total.total.minus(total.fuel).minus(total.repair),
                          )}
                        </td>
                        {manage && <td className={td} />}
                      </tr>
                    </tfoot>
                  </table>
                </div>
              )}
            </Section>

            <Section
              index={2}
              title="ใบเบิกรถในงานนี้"
              count={s.trips.length}
              flush
            >
              {s.trips.length === 0 ? (
                <p className="px-5 py-6 text-center text-sm text-muted">
                  ยังไม่มีใบเบิกรถในงานนี้
                  {open ? " · กด “เบิกรถในงานนี้” หรือ “เพิ่มใบเบิกรถที่มีอยู่” ด้านบน" : ""}
                </p>
              ) : (
                <div className="scroll-thin overflow-x-auto">
                  <table className="w-full min-w-[40rem] text-sm">
                    <thead>
                      <tr className="border-b border-line bg-surface">
                        <th className={th}>วันที่ออก</th>
                        <th className={th}>ใบเบิกรถ</th>
                        <th className={cn(th, "text-right")}>ระยะทาง</th>
                        <th className={cn(th, "text-right")}>เงินสำรอง</th>
                        <th className={cn(th, "text-right")}>ค่าใช้จ่ายเที่ยวนี้</th>
                        {manage && <th className={th} aria-label="จัดการ" />}
                      </tr>
                    </thead>
                    <tbody>
                      {s.trips.map((t) => (
                        <tr
                          key={t.id}
                          className={cn(
                            "dt-row border-b border-line/70 hover:bg-brand-soft/60",
                            t.status === "CANCELLED" && "opacity-60",
                          )}
                        >
                          <td
                            className={cn(td, "whitespace-nowrap text-[13px]")}
                          >
                            {fmtDate(t.departAt)}
                          </td>
                          <td className={cn(td, "min-w-[12rem]")}>
                            <Link
                              href={`/vehicle-trips/${t.id}`}
                              className="font-mono text-brand hover:underline"
                            >
                              {t.docNo}
                            </Link>{" "}
                            <StatusBadge
                              map={VEHICLE_TRIP_STATUS}
                              value={t.status}
                            />
                            <span className="mt-0.5 block truncate text-xs text-muted">
                              {t.plateNo} · {t.driverName} ·{" "}
                              {t.destination || t.purpose}
                            </span>
                          </td>
                          <td
                            className={cn(
                              td,
                              "whitespace-nowrap text-right tabular-nums",
                            )}
                          >
                            {t.distance != null
                              ? `${fmtNumber(t.distance)} กม.`
                              : "-"}
                          </td>
                          <td
                            className={cn(
                              td,
                              "whitespace-nowrap text-right tabular-nums text-muted",
                            )}
                          >
                            {t.advanceAmount.isZero()
                              ? "-"
                              : fmtMoney(t.advanceAmount)}
                            {t.advanceUsed != null && (
                              <span className="block text-[11px]">
                                ใช้จริง {fmtMoney(t.advanceUsed)}
                              </span>
                            )}
                          </td>
                          <td
                            className={cn(
                              td,
                              "whitespace-nowrap text-right font-semibold tabular-nums",
                            )}
                          >
                            {t.cost.isZero() ? (
                              <span className="font-normal text-muted">-</span>
                            ) : (
                              fmtMoney(t.cost)
                            )}
                            {t.costFromSpent ? (
                              <span className="block text-[11px] font-normal text-muted">
                                ตามยอดใช้จริงตอนคืนรถ
                              </span>
                            ) : (
                              t.fuelCount > 0 && (
                                <span className="block text-[11px] font-normal text-muted">
                                  บิลน้ำมัน {fmtNumber(t.fuelLiters)} ลิตร ·{" "}
                                  {t.fuelCount} ใบ
                                </span>
                              )
                            )}
                          </td>
                          {manage && (
                            <td className={cn(td, "text-right")}>
                              {open && (
                                <RemoveFromJob
                                  endpoint={`/api/vehicle-trips/${t.id}/job`}
                                  docNo={t.docNo}
                                />
                              )}
                            </td>
                          )}
                        </tr>
                      ))}
                    </tbody>
                    <tfoot>
                      <tr className="bg-brand-soft/60 font-semibold">
                        <td className={td} colSpan={3}>
                          รวมใบเบิกรถ
                        </td>
                        <td
                          className={cn(
                            td,
                            "whitespace-nowrap text-right font-normal text-muted tabular-nums",
                          )}
                        >
                          {s.advanceTotal.isZero()
                            ? "-"
                            : fmtMoney(s.advanceTotal)}
                        </td>
                        <td
                          className={cn(
                            td,
                            "whitespace-nowrap text-right text-base text-brand tabular-nums",
                          )}
                        >
                          {fmtMoney(total.fuel)}
                        </td>
                        {manage && <td className={td} />}
                      </tr>
                    </tfoot>
                  </table>
                  <p className="border-t border-line px-5 py-2.5 text-[11.5px] text-muted">
                    ค่าใช้จ่ายเที่ยวนี้ = ยอด “ใช้จริง” ที่บันทึกตอนคืนรถ (หรือยอดบิลน้ำมัน
                    ถ้ามากกว่า) · เงินสำรองที่เบิกไปแสดงไว้ให้ดู ไม่บวกซ้ำ
                  </p>
                </div>
              )}
            </Section>

            <Section
              index={3}
              title="งานซ่อมในงานนี้"
              count={s.repairs.length}
              flush
            >
              {s.repairs.length === 0 ? (
                <p className="px-5 py-6 text-center text-sm text-muted">
                  ยังไม่มีงานซ่อมในงานนี้ · เลือกงานได้ตอนแจ้งซ่อม หรือในหน้าใบแจ้งซ่อม
                  {open ? " " : ""}
                  {open && (
                    <Link
                      href={`/maintenance/new?jobId=${job.id}`}
                      className="text-brand hover:underline"
                    >
                      แจ้งซ่อมในงานนี้
                    </Link>
                  )}
                </p>
              ) : (
                <div className="scroll-thin overflow-x-auto">
                  <table className="w-full min-w-[40rem] text-sm">
                    <thead>
                      <tr className="border-b border-line bg-surface">
                        <th className={th}>วันที่แจ้ง</th>
                        <th className={th}>ใบแจ้งซ่อม</th>
                        <th className={cn(th, "text-right")}>ค่าแรง</th>
                        <th className={cn(th, "text-right")}>อะไหล่</th>
                        <th className={cn(th, "whitespace-nowrap text-right")}>
                          อื่น ๆ
                        </th>
                        <th className={cn(th, "text-right")}>รวม</th>
                      </tr>
                    </thead>
                    <tbody>
                      {s.repairs.map((m) => (
                        <tr
                          key={m.id}
                          className={cn(
                            "dt-row border-b border-line/70 hover:bg-brand-soft/60",
                            m.status === "CANCELLED" && "opacity-60",
                          )}
                        >
                          <td
                            className={cn(td, "whitespace-nowrap text-[13px]")}
                          >
                            {fmtDate(m.reportedAt)}
                          </td>
                          <td className={cn(td, "min-w-[12rem]")}>
                            <Link
                              href={`/maintenance/${m.id}`}
                              className="font-mono text-brand hover:underline"
                            >
                              {m.docNo}
                            </Link>{" "}
                            <StatusBadge
                              map={MAINTENANCE_STATUS}
                              value={m.status}
                            />
                            <span className="mt-0.5 block truncate text-xs text-muted">
                              {m.target} · {m.symptom}
                            </span>
                          </td>
                          <td
                            className={cn(
                              td,
                              "whitespace-nowrap text-right tabular-nums",
                            )}
                          >
                            {m.labor.isZero() ? "-" : fmtMoney(m.labor)}
                          </td>
                          <td
                            className={cn(
                              td,
                              "whitespace-nowrap text-right tabular-nums",
                            )}
                          >
                            {m.parts.isZero() ? "-" : fmtMoney(m.parts)}
                          </td>
                          <td
                            className={cn(
                              td,
                              "whitespace-nowrap text-right tabular-nums",
                            )}
                          >
                            {m.other.isZero() ? "-" : fmtMoney(m.other)}
                          </td>
                          <td
                            className={cn(
                              td,
                              "whitespace-nowrap text-right font-semibold tabular-nums",
                            )}
                          >
                            {m.cost.isZero() ? (
                              <span className="font-normal text-muted">-</span>
                            ) : (
                              fmtMoney(m.cost)
                            )}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                    <tfoot>
                      <tr className="bg-brand-soft/60 font-semibold">
                        <td className={td} colSpan={5}>
                          รวมค่าซ่อม
                        </td>
                        <td
                          className={cn(
                            td,
                            "whitespace-nowrap text-right text-base text-brand tabular-nums",
                          )}
                        >
                          {fmtMoney(total.repair)}
                        </td>
                      </tr>
                    </tfoot>
                  </table>
                  <p className="border-t border-line px-5 py-2.5 text-[11.5px] text-muted">
                    นับทุกค่าใช้จ่ายที่บันทึกในใบแจ้งซ่อมแล้ว รวมอะไหล่ที่เบิกจากคลัง
                    (ใบที่ยกเลิกไม่นับ)
                  </p>
                </div>
              )}
            </Section>

            <Section
              index={4}
              title="วัสดุที่ใช้ในงาน (รวมทุกใบเบิก)"
              count={s.materials.length}
              flush
            >
              {s.materials.length === 0 ? (
                <p className="px-5 py-6 text-center text-sm text-muted">
                  ยังไม่มีการจ่ายวัสดุ
                </p>
              ) : (
                <div className="scroll-thin overflow-x-auto">
                  <table className="w-full min-w-[36rem] text-sm">
                    <thead>
                      <tr className="border-b border-line bg-surface">
                        <th className={th}>วัสดุ</th>
                        <th className={cn(th, "text-right")}>จ่าย</th>
                        <th className={cn(th, "text-right")}>คืน</th>
                        <th className={cn(th, "text-right")}>ใช้จริง</th>
                        <th className={cn(th, "text-right")}>มูลค่า (บาท)</th>
                      </tr>
                    </thead>
                    <tbody>
                      {s.materials.map((m) => (
                        <tr
                          key={m.materialId}
                          className="dt-row border-b border-line/70 last:border-0 hover:bg-brand-soft/60"
                        >
                          <td className={td}>
                            <Link
                              href={`/materials/${m.materialId}`}
                              className="font-mono text-[12.5px] text-brand hover:underline"
                            >
                              {m.code}
                            </Link>{" "}
                            {m.name}
                          </td>
                          <td
                            className={cn(
                              td,
                              "whitespace-nowrap text-right tabular-nums",
                            )}
                          >
                            {fmtNumber(m.issued)}
                          </td>
                          <td
                            className={cn(
                              td,
                              "whitespace-nowrap text-right tabular-nums text-muted",
                            )}
                          >
                            {m.returned.isZero() ? "-" : fmtNumber(m.returned)}
                          </td>
                          <td
                            className={cn(
                              td,
                              "whitespace-nowrap text-right font-medium tabular-nums",
                            )}
                          >
                            {fmtNumber(m.net)}{" "}
                            <span className="text-xs font-normal text-muted">
                              {m.unit}
                            </span>
                          </td>
                          <td
                            className={cn(
                              td,
                              "whitespace-nowrap text-right tabular-nums",
                            )}
                          >
                            {fmtMoney(m.value)}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </Section>

            <Section
              index={5}
              title="บิลค่าใช้จ่ายของงาน (สำรองจ่าย / ซื้อฉุกเฉิน)"
              count={s.bills.length}
              flush
            >
              {s.bills.length === 0 ? (
                <p className="px-5 py-6 text-center text-sm text-muted">
                  ยังไม่มีบิล · บันทึกบิลได้ที่หน้ารายละเอียดของแต่ละใบเบิก
                </p>
              ) : (
                <div className="scroll-thin overflow-x-auto">
                  <table className="w-full min-w-[36rem] text-sm">
                    <thead>
                      <tr className="border-b border-line bg-surface">
                        <th className={th}>วันที่จ่าย</th>
                        <th className={th}>รายการ</th>
                        <th className={th}>ใบเบิก</th>
                        <th className={cn(th, "text-right")}>จำนวนเงิน</th>
                      </tr>
                    </thead>
                    <tbody>
                      {s.bills.map((b) => (
                        <tr
                          key={b.id}
                          className="dt-row border-b border-line/70 hover:bg-brand-soft/60"
                        >
                          <td className={cn(td, "whitespace-nowrap")}>
                            {fmtDay(b.paidAt)}
                          </td>
                          <td className={td}>
                            <Badge tone={KIND_TONE[b.kind]}>
                              {EXPENSE_KIND_LABEL[b.kind]}
                            </Badge>{" "}
                            {b.description}
                            {(b.vendor || b.billNo) && (
                              <span className="block text-xs text-muted">
                                {[b.vendor, b.billNo && `บิล ${b.billNo}`]
                                  .filter(Boolean)
                                  .join(" · ")}
                              </span>
                            )}
                          </td>
                          <td
                            className={cn(
                              td,
                              "whitespace-nowrap font-mono text-[12.5px]",
                            )}
                          >
                            <Link
                              href={`/requisitions/${b.requisitionId}`}
                              className="text-brand hover:underline"
                            >
                              {b.requisitionDocNo}
                            </Link>
                          </td>
                          <td
                            className={cn(
                              td,
                              "whitespace-nowrap text-right tabular-nums",
                            )}
                          >
                            {fmtMoney(b.amount)}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                    <tfoot>
                      <tr className="bg-surface font-semibold">
                        <td className={td} colSpan={3}>
                          รวมบิล
                        </td>
                        <td
                          className={cn(
                            td,
                            "whitespace-nowrap text-right tabular-nums",
                          )}
                        >
                          {fmtMoney(s.billTotal)}
                        </td>
                      </tr>
                    </tfoot>
                  </table>
                </div>
              )}
            </Section>

            {s.equipment.length > 0 && (
              <Section
                index={6}
                title="อุปกรณ์ที่ยืมใช้ในงาน"
                count={s.equipment.length}
                flush
              >
                <ul className="divide-y divide-line/70">
                  {s.equipment.map((e) => (
                    <li
                      key={e.id}
                      className="flex items-center justify-between gap-3 px-5 py-2.5 text-sm"
                    >
                      <span className="min-w-0">
                        <span className="font-mono text-[12.5px] text-brand">
                          {e.code}
                        </span>{" "}
                        {e.name}
                        <span className="block text-xs text-muted">
                          ใบเบิก {e.requisitionDocNo}
                        </span>
                      </span>
                      {e.isOut ? (
                        <Badge tone="warning">ยังไม่คืน</Badge>
                      ) : e.returnedAt ? (
                        <Badge tone="success">คืนแล้ว</Badge>
                      ) : (
                        <Badge>ยังไม่จ่าย</Badge>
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
            <SideCard title="ข้อมูลงาน">
              <MetaList
                items={[
                  {
                    label: "เลขที่งาน",
                    value: <span className="font-mono">{job.docNo}</span>,
                  },
                  { label: "สถานที่", value: job.location ?? "-" },
                  { label: "ลูกค้า / หน่วยงาน", value: job.customer ?? "-" },
                  { label: "วันเริ่มงาน", value: fmtDay(job.startDate) },
                  {
                    label: "วันสิ้นสุด",
                    value: job.endDate ? fmtDay(job.endDate) : "ยังไม่สิ้นสุด",
                  },
                  { label: "วันที่มีการเบิก / ใช้รถ", value: `${s.workDays} วัน` },
                  { label: "เปิดงานโดย", value: s.createdByName ?? "-" },
                ]}
              />
              {job.description && (
                <p className="mt-3 whitespace-pre-line border-t border-line pt-3 text-sm text-fg/85">
                  {job.description}
                </p>
              )}
            </SideCard>
            <SideCard title="วิธีคิดค่าใช้จ่าย">
              <p className="flex items-start gap-2 text-[12.5px] leading-relaxed text-muted">
                <Icon name="info" size={15} className="mt-0.5 shrink-0" />
                <span>
                  รวมทุกใบเบิกในงาน: วัสดุที่จ่าย (ราคา ณ วันที่จ่าย) − วัสดุที่คืนเข้าคลัง +
                  สำรองจ่าย + ซื้อฉุกเฉิน และค่าใช้จ่ายของทุกใบเบิกรถในงาน
                  (ยอดใช้จริงตอนคืนรถ หรือบิลน้ำมัน ถ้ามากกว่า) · ใบที่ยกเลิก/ไม่อนุมัติมีค่าเป็น 0
                </span>
              </p>
            </SideCard>
          </>
        }
      />
    </>
  );
}

function Money({
  v,
  minus,
}: {
  v: { isZero(): boolean; toString(): string };
  minus?: boolean;
}) {
  return (
    <td
      className={cn(
        td,
        "whitespace-nowrap text-right tabular-nums",
        v.isZero() ? "text-muted" : minus ? "text-success" : "",
      )}
    >
      {v.isZero() ? "-" : `${minus ? "− " : ""}${fmtMoney(v.toString())}`}
    </td>
  );
}
