import type { Metadata } from "next";
import { Badge } from "@/components/ui/badge";
import { Kpi } from "@/components/ui/command";
import { DataTable } from "@/components/ui/data-table";
import { FilterBar, FilterSelect } from "@/components/ui/filter-bar";
import { PageHeader, Section } from "@/components/ui/page-header";
import { requireActor } from "@/lib/auth/current";
import { can } from "@/lib/authz";
import { fmtDay, fmtMoney, fmtNumber } from "@/lib/format";
import { employeeOptions } from "@/lib/options";
import { param, type SearchParams } from "@/lib/search-params";
import { CERT_STATUS, TRAINING_SOON_DAYS, type CertStatus } from "@/lib/training";
import { listTraining } from "@/services/training";
import { TrainingForm, TrainingRowActions } from "./training-form";

export const metadata: Metadata = { title: "อบรม & ใบเซอร์" };
const LEGACY: Record<string, CertStatus> = { expired: "expired", soon: "soon" };

/** Training history and certificates, with what expires within 60 days (renewed certificates no longer count). */
export default async function TrainingPage({ searchParams }: { searchParams: Promise<SearchParams> }) {
  const actor = await requireActor("training:read");
  const sp = await searchParams;
  const writer = can(actor, "training:write");
  const rawStatus = param(sp, "status") ?? LEGACY[param(sp, "expiry") ?? ""] ?? "";
  const status = (rawStatus in CERT_STATUS ? rawStatus : "") as CertStatus | "";
  const employeeId = param(sp, "employee") ?? "";
  const [all, emps] = await Promise.all([listTraining(actor, { employeeId: employeeId || undefined }), employeeOptions()]);
  const rows = status ? all.filter((r) => r.status === status && !r.superseded) : all;
  const live = all.filter((r) => !r.superseded);
  const n = (s: CertStatus) => live.filter((r) => r.status === s).length;
  const year = new Date().getFullYear().toString();
  const thisYear = all.filter((r) => r.date.startsWith(year));
  return (
    <>
      <PageHeader title="อบรม & ใบเซอร์" description={`บันทึกการอบรม แนบสำเนาใบเซอร์ ระบบแจ้งเตือนเมื่อใบเซอร์ใกล้หมดอายุ (ภายใน ${TRAINING_SOON_DAYS} วัน) ใบที่ต่ออายุแล้วไม่แจ้งซ้ำ`} />
      <div className="mb-4 grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Kpi label="หมดอายุแล้ว" value={fmtNumber(n("expired"))} unit="ใบ" accent={n("expired") ? "brand" : undefined} />
        <Kpi label={`ใกล้หมด (${TRAINING_SOON_DAYS} วัน)`} value={fmtNumber(n("soon"))} unit="ใบ" />
        <Kpi label={`อบรมปี ${Number(year) + 543}`} value={fmtNumber(thisYear.length)} unit="คน-ครั้ง" />
        <Kpi label="ชั่วโมงอบรมปีนี้" value={fmtNumber(thisYear.reduce((a, r) => a + (r.hours ?? 0), 0))} unit="ชม." />
      </div>
      <div className={writer ? "grid gap-5 xl:grid-cols-[minmax(0,1.5fr)_minmax(0,1fr)]" : ""}>
        <div className="min-w-0">
          <FilterBar basePath="/training">
            <FilterSelect label="พนักงาน" name="employee" defaultValue={employeeId} options={emps} allLabel="ทุกคน" />
            <FilterSelect label="สถานะใบเซอร์" name="status" defaultValue={status} options={(Object.keys(CERT_STATUS) as CertStatus[]).map((k) => ({ value: k, label: CERT_STATUS[k].label }))} />
          </FilterBar>
          <DataTable
            rows={rows}
            rowKey={(r) => r.id}
            empty="ยังไม่มีประวัติอบรม"
            columns={[
              { header: "พนักงาน", cell: (r) => <><span className="font-medium">{r.employeeName}</span><span className="block text-[11.5px] text-muted">{r.employeeCode}</span></> },
              { header: "หลักสูตร", cell: (r) => <><span>{r.course}</span><span className="block text-[11.5px] text-muted">{[r.kind, r.provider, r.hours ? `${r.hours} ชม.` : null, r.cost ? `${fmtMoney(r.cost)} บาท` : null].filter(Boolean).join(" · ")}</span></> },
              { header: "วันที่อบรม", className: "whitespace-nowrap", hideBelow: "md", cell: (r) => (r.toDate && r.toDate !== r.date ? `${fmtDay(r.date)} – ${fmtDay(r.toDate)}` : fmtDay(r.date)) },
              { header: "ใบเซอร์", cell: (r) => (
                <span className="flex flex-col items-start gap-1">
                  <Badge tone={r.superseded ? "neutral" : CERT_STATUS[r.status].tone}>{r.superseded ? "ต่ออายุแล้ว" : CERT_STATUS[r.status].label}{r.expiryDate ? ` ${fmtDay(r.expiryDate)}` : ""}</Badge>
                  {(r.certificateNo || r.certificateId) && <span className="text-[11.5px] text-muted">{r.certificateNo ? `เลขที่ ${r.certificateNo}` : ""}{r.certificateId ? <> · <a className="text-brand hover:underline" href={`/api/attachments/${r.certificateId}`} target="_blank" rel="noreferrer">ดูสำเนา</a></> : null}</span>}
                </span>
              ) },
              ...(writer ? [{ header: "", align: "right" as const, cell: (r: (typeof rows)[number]) => <TrainingRowActions row={r} /> }] : []),
            ]}
          />
        </div>
        {writer && (
          <Section title="บันทึกการอบรม">
            <TrainingForm employees={emps} />
          </Section>
        )}
      </div>
    </>
  );
}
