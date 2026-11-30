import type { Metadata } from "next";
import { buttonClass } from "@/components/ui/button";
import { Kpi } from "@/components/ui/command";
import { DataTable } from "@/components/ui/data-table";
import { FilterBar, FilterSelect } from "@/components/ui/filter-bar";
import { Icon } from "@/components/ui/icon";
import { PageHeader } from "@/components/ui/page-header";
import { requireActor } from "@/lib/auth/current";
import { can } from "@/lib/authz";
import { bangkokNow } from "@/lib/clock";
import { fmtMoney, fmtMonth, fmtNumber } from "@/lib/format";
import { hrSettings } from "@/lib/hr-settings";
import { fundRate, ssoCap } from "@/lib/payroll";
import { monthOptions } from "@/lib/request-status";
import { param, type SearchParams } from "@/lib/search-params";
import { payroll } from "@/services/payroll";

export const metadata: Metadata = { title: "ประกันสังคม & กองทุน" };

/** The month's social security contributions (employee 5% + employer 5%) and the provident fund, ready to remit. */
export default async function SsoPage({ searchParams }: { searchParams: Promise<SearchParams> }) {
  const actor = await requireActor("payroll:read");
  const sp = await searchParams;
  const today = bangkokNow().date;
  const month = /^\d{4}-\d{2}$/.test(param(sp, "month") ?? "") ? param(sp, "month")! : today.slice(0, 7);
  const [rows, settings] = await Promise.all([payroll(month, 0), hrSettings()]);
  const list = rows.filter((r) => r.pay.sso > 0 || r.pay.fund > 0).map((r) => ({ ...r, wage: r.pay.gross - r.pay.otAmt }));
  const sso = list.reduce((n, r) => n + r.pay.sso, 0);
  const fund = list.reduce((n, r) => n + r.pay.fund, 0);
  const rate = fundRate(month, settings.providentFund);
  return (
    <>
      <PageHeader
        title="ประกันสังคม & กองทุน"
        description={`${fmtMonth(Number(month.slice(0, 4)), Number(month.slice(5)))} · เงินสมทบ 5% ของค่าจ้าง 1,650–${ssoCap(Number(month.slice(0, 4))).toLocaleString("th-TH")} บาท ทั้งลูกจ้างและนายจ้าง${rate ? ` · กองทุนสงเคราะห์ลูกจ้าง ${rate}%` : ""}`}
        actions={can(actor, "report:export") ? <a href={`/api/payroll/export?month=${month}&part=0&kind=sso`} className={buttonClass("secondary")}><Icon name="download" size={16} /> CSV นำส่ง</a> : undefined}
      />
      <div className="mb-4 grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Kpi label="ผู้ประกันตน" value={fmtNumber(list.filter((r) => r.pay.sso > 0).length)} unit="คน" />
        <Kpi label="ส่วนลูกจ้าง" value={fmtMoney(sso)} unit="บาท" accent="brand" />
        <Kpi label="ส่วนนายจ้าง" value={fmtMoney(sso)} unit="บาท" accent="brand" />
        <Kpi label="รวมนำส่ง สปส." value={fmtMoney(sso * 2)} unit="บาท" accent="success" hint={fund ? `กองทุนรวม ${fmtMoney(fund)} บาท` : undefined} />
      </div>
      <FilterBar basePath="/social-security">
        <FilterSelect label="เดือน" name="month" defaultValue={month} options={monthOptions(today)} />
      </FilterBar>
      <DataTable
        rows={list}
        rowKey={(r) => r.employee.id}
        rowHref={(r) => `/employees/${r.employee.id}`}
        columns={[
          { header: "รหัส", className: "font-mono", cell: (r) => r.employee.code },
          { header: "ชื่อ-นามสกุล", cell: (r) => r.employee.fullName },
          { header: "ค่าจ้างที่ใช้คำนวณ", align: "right", className: "tabular-nums", cell: (r) => fmtMoney(r.wage) },
          { header: "ลูกจ้าง 5%", align: "right", className: "tabular-nums", cell: (r) => fmtMoney(r.pay.sso) },
          { header: "นายจ้าง 5%", align: "right", className: "tabular-nums", cell: (r) => fmtMoney(r.pay.sso) },
          { header: "กองทุน", align: "right", className: "tabular-nums", cell: (r) => (r.pay.fund ? fmtMoney(r.pay.fund) : "-") },
        ]}
      />
      <p className="mt-2 text-xs text-muted">พนักงานที่ตั้ง “ไม่เข้าประกันสังคม” และเดือนที่ไม่มีค่าจ้างไม่ถูกหัก · อัตราและเพดานเป็นข้อมูลช่วย ควรตรวจกับสำนักงานประกันสังคมก่อนนำส่ง</p>
    </>
  );
}
