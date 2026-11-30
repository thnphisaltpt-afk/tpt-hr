import { BackdatedBadge } from "@/components/ui/backdated-badge";
import { backdatedAt } from "@/lib/backdated";
import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { JobPicker } from "@/components/job-picker";
import { Badge, StatusBadge } from "@/components/ui/badge";
import { AttachmentPanel } from "@/components/ui/attachment-uploader";
import { ButtonLink } from "@/components/ui/button";
import { DeleteButton } from "@/components/ui/delete-button";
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
import { prisma } from "@/lib/db";
import { dateTimeInput, fmtDateTime, fmtMoney, fmtNumber } from "@/lib/format";
import { VEHICLE_TRIP_STATUS } from "@/lib/status-labels";
import { openJobOptions } from "@/services/job";
import { getTripDetail } from "@/services/vehicle";
import { FuelDialog } from "../fuel-dialog";
import { TripActions } from "./trip-actions";

export const metadata: Metadata = { title: "รายละเอียดใบเบิกรถ" };

export default async function TripDetailPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const actor = await requireActor("vehicle:read");
  const { id } = await params;
  const t = await getTripDetail(id);
  if (!t) notFound();
  const openJobs = await openJobOptions();
  const jobManager =
    can(actor, "requisition:approve") || can(actor, "vehicle:manage");
  const files = await prisma.attachment.findMany({
    where: {
      module: { in: ["vehicle_trip", "fuel"] },
      refId: { in: [t.id, ...t.fuels.map((f) => f.id)] },
    },
    orderBy: { createdAt: "asc" },
  });
  const tripFiles = files.filter((a) => a.module === "vehicle_trip");
  const billFiles = (fuelId: string) =>
    files
      .filter((a) => a.module === "fuel" && a.refId === fuelId)
      .map((a) => ({
        id: a.id,
        fileName: a.fileName,
        mimeType: a.mimeType,
        kind: a.kind,
      }));
  const mine = t.requesterId === actor.id || can(actor, "vehicle:manage");
  const editable =
    can(actor, "vehicle:use") && mine && t.status !== "CANCELLED";
  const canAttach = can(actor, "vehicle:use") && mine; // photos can be fixed even on a cancelled trip
  const distance =
    t.endMileage != null && t.startMileage != null
      ? t.endMileage - t.startMileage
      : null;
  const { used, balance } = t.settlement;

  return (
    <>
      <DetailHeader
        printHref={`/print/vehicle-trips/${t.id}`}
        title={t.docNo}
        subtitle={`${t.vehicle.plateNo} · คนขับ ${t.driverName} · ${t.purpose}`}
        status={
          <span className="flex flex-wrap items-center gap-1.5">
            <StatusBadge map={VEHICLE_TRIP_STATUS} value={t.status} />
            <BackdatedBadge
              show={backdatedAt(t.departAt, t.createdAt)}
              at={t.departAt}
              keyedAt={t.createdAt}
            />
          </span>
        }
        alert={
          t.status === "CANCELLED" && t.cancelReason ? (
            <Notice tone="info">ยกเลิกแล้ว: {t.cancelReason}</Notice>
          ) : undefined
        }
        actions={
          <>
            <TripActions
              id={t.id}
              now={dateTimeInput(new Date())}
              startMileage={t.startMileage}
              advance={Number(t.advanceAmount)}
              fuelAmount={Number(t.fuelAmount)}
              can={{
                return: t.status === "OUT" && editable,
                cancel: t.status === "OUT" && editable,
              }}
            />
            {can(actor, "vehicle:use") && (
              <ButtonLink
                href={`/vehicle-trips/new?copy=${t.id}`}
                size="sm"
                variant="secondary"
              >
                ทำซ้ำใบนี้
              </ButtonLink>
            )}
          </>
        }
      />
      <DetailBody
        main={
          <>
            <Section
              index={1}
              title="บิลน้ำมัน"
              count={t.fuels.length}
              aside={
                editable && (
                  <FuelDialog
                    initial={{
                      vehicleId: t.vehicleId,
                      tripId: t.id,
                      filledAt: dateTimeInput(new Date()),
                      billNo: "",
                      liters: "",
                      amount: "",
                      station: t.fuels[0]?.station ?? "",
                      mileage: String(t.endMileage ?? t.startMileage ?? ""),
                      note: "",
                    }}
                  />
                )
              }
            >
              {t.fuels.length === 0 ? (
                <p className="text-sm text-muted">
                  ยังไม่มีบิลน้ำมันในใบเบิกนี้
                  {editable
                    ? " กด “เพิ่มบิลน้ำมัน” เพื่อบันทึกเลขบิล จำนวนลิตร ราคา และรูปบิล"
                    : ""}
                </p>
              ) : (
                <div className="space-y-3">
                  {t.fuels.map((f) => (
                    <div key={f.id} className="rounded-lg border border-line">
                      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-line bg-surface px-4 py-2.5 text-sm">
                        <span>
                          <span className="font-mono font-medium">
                            {f.billNo || "ไม่มีเลขบิล"}
                          </span>
                          <span className="ml-2 text-muted">
                            {fmtDateTime(f.filledAt)}
                          </span>
                        </span>
                        {editable && (
                          <span className="flex items-center gap-1">
                            <FuelDialog
                              initial={{
                                id: f.id,
                                vehicleId: f.vehicleId,
                                tripId: f.tripId,
                                filledAt: dateTimeInput(f.filledAt),
                                billNo: f.billNo ?? "",
                                liters: String(f.liters),
                                amount: String(f.amount),
                                station: f.station ?? "",
                                mileage:
                                  f.mileage != null ? String(f.mileage) : "",
                                note: f.note ?? "",
                              }}
                            />
                            <DeleteButton
                              endpoint={`/api/fuel/${f.id}`}
                              name={`บิลน้ำมัน ${f.billNo || fmtDateTime(f.filledAt)}`}
                              description="ลบบิลนี้และรูปบิลที่แนบ ยอดจะหายจากค่าใช้จ่ายประจำเดือน"
                            />
                          </span>
                        )}
                      </div>
                      <div className="space-y-3 px-4 py-3">
                        <dl className="grid grid-cols-2 gap-x-4 gap-y-1 text-sm sm:grid-cols-4">
                          <div>
                            <dt className="text-xs text-muted">จำนวน</dt>
                            <dd className="font-medium">
                              {fmtNumber(f.liters, 3)} ลิตร
                            </dd>
                          </div>
                          <div>
                            <dt className="text-xs text-muted">ราคา</dt>
                            <dd className="font-medium">
                              {fmtMoney(f.amount)} บาท
                            </dd>
                          </div>
                          <div>
                            <dt className="text-xs text-muted">บาท/ลิตร</dt>
                            <dd>
                              {Number(f.liters) > 0
                                ? fmtMoney(Number(f.amount) / Number(f.liters))
                                : "-"}
                            </dd>
                          </div>
                          <div>
                            <dt className="text-xs text-muted">ปั๊ม · เลขไมล์</dt>
                            <dd>
                              {[
                                f.station,
                                f.mileage != null ? fmtNumber(f.mileage) : null,
                              ]
                                .filter(Boolean)
                                .join(" · ") || "-"}
                            </dd>
                          </div>
                        </dl>
                        {f.note && (
                          <p className="text-sm text-muted">{f.note}</p>
                        )}
                        <AttachmentPanel
                          module="fuel"
                          refId={f.id}
                          canEdit={canAttach}
                          kinds={[{ value: "bill", label: "รูปบิลน้ำมัน" }]}
                          items={billFiles(f.id)}
                        />
                      </div>
                    </div>
                  ))}
                  <p className="text-right text-sm">
                    รวม <b>{fmtNumber(t.fuelLiters, 3)}</b> ลิตร ·{" "}
                    <b>{fmtMoney(t.fuelAmount)}</b> บาท
                  </p>
                </div>
              )}
            </Section>
            <Section
              index={2}
              title="รูปภาพและเอกสารประกอบ"
              count={tripFiles.length}
              collapsible
              defaultOpen={tripFiles.length > 0}
            >
              <AttachmentPanel
                module="vehicle_trip"
                refId={t.id}
                canEdit={canAttach}
                kinds={[
                  {
                    value: "image",
                    label: "รูปภาพ (หน้าปัดไมล์ สภาพรถ ใบเสร็จอื่น ๆ)",
                    imagesOnly: true,
                  },
                  { value: "document", label: "เอกสาร" },
                ]}
                items={tripFiles.map((a) => ({
                  id: a.id,
                  fileName: a.fileName,
                  mimeType: a.mimeType,
                  kind: a.kind,
                }))}
              />
            </Section>
          </>
        }
        aside={
          <>
            <SideCard title="งาน">
              {t.job ? (
                <p className="mb-3 text-sm">
                  {can(actor, "requisition:read_all") ? (
                    <Link
                      href={`/jobs/${t.job.id}`}
                      className="font-mono text-brand hover:underline"
                    >
                      {t.job.docNo}
                    </Link>
                  ) : (
                    <span className="font-mono">{t.job.docNo}</span>
                  )}{" "}
                  {t.job.name}
                  {t.job.status === "CLOSED" && (
                    <Badge className="ml-1.5">ปิดงานแล้ว</Badge>
                  )}
                </p>
              ) : (
                <p className="mb-3 text-sm text-muted">ใบเบิกรถนี้ยังไม่อยู่ในงานใด</p>
              )}
              {(t.requesterId === actor.id || jobManager) &&
                t.status !== "CANCELLED" &&
                (t.job?.status !== "CLOSED" || jobManager) && (
                  <JobPicker
                    endpoint={`/api/vehicle-trips/${t.id}/job`}
                    current={t.job?.id ?? ""}
                    jobs={
                      t.job && !openJobs.some((j) => j.id === t.job!.id)
                        ? [t.job, ...openJobs]
                        : openJobs
                    }
                  />
                )}
              <p className="mt-2 text-[11.5px] leading-relaxed text-muted">
                ค่าใช้จ่ายของเที่ยวนี้ (ยอดใช้จริงตอนคืนรถ หรือบิลน้ำมัน ถ้ามากกว่า)
                นับรวมในสรุปงาน
              </p>
            </SideCard>
            <SideCard title="รถและคนขับ">
              <MetaList
                items={[
                  {
                    label: "รถ",
                    value: (
                      <Link
                        href={`/vehicles/${t.vehicleId}`}
                        className="text-brand hover:underline"
                      >
                        {[t.vehicle.plateNo, t.vehicle.brand, t.vehicle.model]
                          .filter(Boolean)
                          .join(" ")}
                      </Link>
                    ),
                  },
                  { label: "คนขับ", value: t.driverName },
                  { label: "ผู้เบิก", value: t.requesterName },
                  { label: "วัตถุประสงค์", value: t.purpose },
                  { label: "ปลายทาง", value: t.destination || "-" },
                  ...(t.note ? [{ label: "หมายเหตุ", value: t.note }] : []),
                ]}
              />
            </SideCard>
            <SideCard title="เวลาและเลขไมล์">
              <MetaList
                items={[
                  { label: "ออก", value: fmtDateTime(t.departAt) },
                  {
                    label: "คาดว่าจะคืน",
                    value: fmtDateTime(t.expectedReturnAt),
                  },
                  { label: "คืนรถ", value: fmtDateTime(t.returnedAt) },
                  {
                    label: "ไมล์ออก / คืน",
                    value: `${t.startMileage != null ? fmtNumber(t.startMileage) : "-"} / ${t.endMileage != null ? fmtNumber(t.endMileage) : "-"}`,
                  },
                  ...(distance != null
                    ? [
                        {
                          label: "ระยะทาง",
                          value: `${fmtNumber(distance)} กม.`,
                        },
                      ]
                    : []),
                ]}
              />
            </SideCard>
            <SideCard title="เงินสำรองจ่าย">
              <MetaList
                items={[
                  {
                    label: "เบิกสำรอง",
                    value: `${fmtMoney(t.advanceAmount)} บาท`,
                  },
                  {
                    label: "ค่าน้ำมันตามบิล",
                    value: `${fmtMoney(t.fuelAmount)} บาท`,
                  },
                  {
                    label: "ใช้จริง",
                    value: used != null ? `${fmtMoney(used)} บาท` : "รอคืนรถ",
                  },
                  ...(balance != null && Number(t.advanceAmount) > 0
                    ? [
                        {
                          label: balance.isNegative()
                            ? "บริษัทจ่ายเพิ่ม"
                            : "คืนเงินบริษัท",
                          value: (
                            <b
                              className={
                                balance.isNegative() ? "text-danger" : undefined
                              }
                            >
                              {fmtMoney(balance.abs())} บาท
                            </b>
                          ),
                        },
                      ]
                    : []),
                ]}
              />
            </SideCard>
          </>
        }
      />
    </>
  );
}
