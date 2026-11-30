import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { Badge } from "@/components/ui/badge";
import { AttachmentPanel } from "@/components/ui/attachment-uploader";
import { DataTable } from "@/components/ui/data-table";
import { DefinitionGrid, DetailBody, DetailHeader, MetaList, Section } from "@/components/ui/page-header";
import { requireActor } from "@/lib/auth/current";
import { can } from "@/lib/authz";
import { prisma } from "@/lib/db";
import { AppError } from "@/lib/errors";
import { fmtDateTime, fmtDay, fmtMoney, fmtNumber } from "@/lib/format";
import { ymd } from "@/lib/workday";
import { getEmployee } from "@/services/employee";
import { EmployeeActions } from "./employee-actions";

export const metadata: Metadata = { title: "แฟ้มพนักงาน" };

const KIND_LABEL: Record<string, string> = { photo: "รูปถ่าย", id_card: "สำเนาบัตรประชาชน", house_reg: "สำเนาทะเบียนบ้าน", application: "ใบสมัครงาน", document: "เอกสารอื่น" };

function age(birth: Date | null) {
  if (!birth) return null;
  const now = new Date();
  let y = now.getUTCFullYear() - birth.getUTCFullYear();
  if (now.getUTCMonth() < birth.getUTCMonth() || (now.getUTCMonth() === birth.getUTCMonth() && now.getUTCDate() < birth.getUTCDate())) y--;
  return y;
}

/**
 * One employee's file. Left: work details, personal details (only for those allowed), documents, recent time.
 * Right: badge QR and the record's dates. Personal data and pay are left out for roles that may not see them.
 */
export default async function EmployeePage({ params }: { params: Promise<{ id: string }> }) {
  const actor = await requireActor();
  const { id } = await params;
  const e = await getEmployee(actor, id).catch((err) => {
    if (err instanceof AppError && err.status === 404) notFound();
    throw err;
  });
  const self = e.user?.id === actor.id;
  const canWrite = can(actor, "employee:write");
  const [files, logs, leaves, warnings] = await Promise.all([
    e.canSeeSensitive ? prisma.attachment.findMany({ where: { module: "employee", refId: id }, orderBy: { createdAt: "asc" } }) : [],
    prisma.timeLog.findMany({ where: { employeeId: id }, orderBy: [{ workDate: "desc" }, { kind: "asc" }], take: 20 }),
    prisma.leaveRecord.findMany({ where: { employeeId: id }, orderBy: { fromDate: "desc" }, take: 10 }),
    can(actor, "warning:read") ? prisma.warningLetter.findMany({ where: { employeeId: id }, orderBy: { date: "desc" } }) : [],
  ]);
  const days = new Map<string, { date: Date; in?: (typeof logs)[number]; out?: (typeof logs)[number] }>();
  for (const l of logs) {
    const k = ymd(l.workDate);
    const d = days.get(k) ?? { date: l.workDate };
    if (l.kind === "IN") d.in = l;
    else d.out = l;
    days.set(k, d);
  }
  const ageY = age(e.birthDate ? new Date(e.birthDate) : null);

  return (
    <>
      <DetailHeader
        title={
          <span className="flex items-center gap-3">
            {e.photoId ? (
              // eslint-disable-next-line @next/next/no-img-element -- permission-checked attachment API
              <img src={`/api/attachments/${e.photoId}`} alt="" className="h-14 w-14 shrink-0 rounded-full border-2 border-white object-cover shadow-card" />
            ) : null}
            <span>
              {e.fullName}
              {e.nickname && <span className="text-muted"> ({e.nickname})</span>}
            </span>
          </span>
        }
        subtitle={[e.code, e.position, e.department?.name].filter(Boolean).join(" · ")}
        status={
          <span className="inline-flex flex-wrap gap-2">
            {e.status === "RESIGNED" ? <Badge tone="danger">ลาออกแล้ว {fmtDay(e.endDate)}</Badge> : <Badge tone="success">ทำงานอยู่</Badge>}
            <Badge tone={e.payType === "MONTHLY" ? "info" : "neutral"}>{e.payType === "MONTHLY" ? "รายเดือน" : "รายวัน"}</Badge>
            {e.noSocialSecurity && <Badge tone="warning">ไม่เข้าประกันสังคม</Badge>}
          </span>
        }
        actions={<EmployeeActions id={e.id} code={e.code} canWrite={canWrite} canResign={can(actor, "employee:resign")} active={e.status === "ACTIVE"} />}
      />
      <DetailBody
        main={
          <>
            <Section index={1} title="ข้อมูลการทำงาน">
              <DefinitionGrid
                items={[
                  { label: "ตำแหน่ง", value: e.position || "-" },
                  { label: "แผนก", value: e.department?.name ?? "-" },
                  { label: "ไซต์ประจำ", value: e.site?.name ?? "-" },
                  { label: "วันเริ่มงาน", value: e.hireDate ? fmtDay(e.hireDate) : "-" },
                  ...(e.canSeePay
                    ? [
                        { label: e.payType === "MONTHLY" ? "เงินเดือน" : "ค่าจ้างต่อวัน", value: `${fmtMoney(e.payRate)} บาท` },
                        { label: "เบี้ยเลี้ยง / ค่าตำแหน่ง / เบี้ยขยัน", value: `${fmtMoney(e.allowance)} / ${fmtMoney(e.positionAllowance)} / ${fmtMoney(e.diligence)} บาท` },
                      ]
                    : []),
                ]}
              />
            </Section>
            {e.canSeeSensitive && (
              <Section index={2} title="ข้อมูลส่วนบุคคล">
                <DefinitionGrid
                  items={[
                    { label: "เลขบัตรประชาชน", value: e.nationalId ? <span className="font-mono">{e.nationalId.replace(/^(\d)(\d{4})(\d{5})(\d{2})(\d)$/, "$1-$2-$3-$4-$5")}</span> : "-" },
                    { label: "วันเกิด", value: e.birthDate ? `${fmtDay(e.birthDate)}${ageY != null ? ` (อายุ ${ageY} ปี)` : ""}` : "-" },
                    { label: "โทรศัพท์", value: e.phone ?? "-" },
                    { label: "ที่อยู่", value: <span className="whitespace-pre-line">{e.address ?? "-"}</span> },
                  ]}
                />
              </Section>
            )}
            {e.canSeeSensitive && (
              <Section index={3} title="รูปและเอกสารประจำตัว" count={files.length}>
                <AttachmentPanel
                  module="employee"
                  refId={e.id}
                  canEdit={canWrite}
                  kinds={Object.entries(KIND_LABEL).map(([value, label]) => ({ value, label, imagesOnly: value === "photo" }))}
                  items={files.map((f) => ({ id: f.id, fileName: `${KIND_LABEL[f.kind] ?? f.kind} · ${f.fileName}`, mimeType: f.mimeType, kind: f.kind }))}
                />
              </Section>
            )}
            <Section index={4} title="เวลาทำงานล่าสุด" count={days.size} aside={<Link href={`/attendance?employee=${e.id}`} className="text-xs font-semibold text-brand-ink hover:underline">ดูตารางมาทำงาน →</Link>}>
              <DataTable
                flush
                rows={[...days.values()]}
                rowKey={(d) => ymd(d.date)}
                columns={[
                  { header: "วันที่", className: "whitespace-nowrap", cell: (d) => fmtDay(d.date) },
                  { header: "เข้า", className: "font-mono tabular-nums", cell: (d) => d.in?.time ?? "-" },
                  { header: "ออก", className: "font-mono tabular-nums", cell: (d) => d.out?.time ?? "-" },
                  { header: "สถานะ", cell: (d) => (d.in ? <Badge tone={d.in.status === "ปกติ" ? "success" : "warning"}>{d.in.status}</Badge> : "-") },
                  { header: "สถานที่", hideBelow: "md", cell: (d) => d.in?.siteName ?? "-" },
                ]}
              />
            </Section>
          </>
        }
        aside={
          <>
            {(canWrite || self) && e.status === "ACTIVE" && (
              <Section title="บัตร QR ลงเวลา">
                <div className="flex flex-col items-center gap-2 text-center">
                  {/* eslint-disable-next-line @next/next/no-img-element -- generated per request, holds the badge secret */}
                  <img src={`/api/employees/${e.id}/qr`} alt={`QR ลงเวลาของ ${e.code}`} className="h-40 w-40 rounded-lg border border-line bg-white p-2" />
                  <p className="text-xs text-muted">{e.qrIssuedAt ? `ออกเมื่อ ${fmtDateTime(e.qrIssuedAt)}` : "QR เดิมจากระบบก่อนหน้า"} · สแกนที่เครื่องหน้าทางเข้า</p>
                </div>
              </Section>
            )}
            <Section title="การลาล่าสุด" count={leaves.length}>
              {leaves.length === 0 ? (
                <p className="text-sm text-muted">ไม่มีการลา</p>
              ) : (
                <MetaList items={leaves.map((l) => ({ label: `${fmtDay(l.fromDate)}${l.toDate.getTime() !== l.fromDate.getTime() ? ` – ${fmtDay(l.toDate)}` : ""}`, value: `${l.type} ${fmtNumber(l.days)} วัน` }))} />
              )}
            </Section>
            {can(actor, "warning:read") && (
              <Section title="หนังสือตักเตือน" count={warnings.length}>
                {warnings.length === 0 ? (
                  <p className="text-sm text-muted">ไม่มี</p>
                ) : (
                  <MetaList items={warnings.map((w) => ({ label: `${w.docNo} · ${fmtDay(w.date)}`, value: `${w.type} (${w.levelText || `ครั้งที่ ${w.level}`})` }))} />
                )}
              </Section>
            )}
            <Section title="บัญชีผู้ใช้">
              <p className="text-sm">{e.user ? <span className="font-mono">{e.user.username}</span> : <span className="text-muted">ยังไม่ได้ผูกบัญชี</span>}</p>
            </Section>
          </>
        }
      />
    </>
  );
}
