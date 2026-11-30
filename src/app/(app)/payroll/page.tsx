import type { Metadata } from "next";
import Link from "next/link";
import { buttonClass } from "@/components/ui/button";
import { Kpi } from "@/components/ui/command";
import { FilterBar, FilterSelect } from "@/components/ui/filter-bar";
import { Icon } from "@/components/ui/icon";
import { PageHeader } from "@/components/ui/page-header";
import { requireActor } from "@/lib/auth/current";
import { can } from "@/lib/authz";
import { bangkokNow } from "@/lib/clock";
import { fmtMoney, fmtMonth, fmtNumber } from "@/lib/format";
import { periodLabel, type Part } from "@/lib/payroll";
import { monthOptions } from "@/lib/request-status";
import { param, type SearchParams } from "@/lib/search-params";
import { payrollFor } from "@/services/payroll";
import { PayTable, type PayTableRow } from "./pay-table";

export const metadata: Metadata = { title: "เงินเดือน & สลิป" };

/** Period pay for everyone. Totals across the top; the table; payslips and CSV from the header. */
export default async function PayrollPage({ searchParams }: { searchParams: Promise<SearchParams> }) {
  const actor = await requireActor();
  const sp = await searchParams;
  const today = bangkokNow().date;
  const month = /^\d{4}-\d{2}$/.test(param(sp, "month") ?? "") ? param(sp, "month")! : today.slice(0, 7);
  const part = (["0", "1", "2"].includes(param(sp, "part") ?? "") ? Number(param(sp, "part")) : Number(today.slice(8)) <= 15 ? 1 : 2) as Part;
  const type = param(sp, "type");
  const all = await payrollFor(actor, month, part);
  const rows = all.filter((r) => (!type || r.employee.payType === type) && (r.pay.gross > 0 || r.pay.days > 0 || r.pay.overridden.length > 0));
  const view: PayTableRow[] = rows.map((r) => {
    const pick = (o: Record<string, unknown>) => Object.fromEntries(["base", "otAmt", "allow", "dil", "sso", "tax", "fund", "advDed", "oth", "reimb"].map((k) => [k, Number(o[k] ?? 0)])) as PayTableRow["v"];
    return {
      id: r.employee.id,
      code: r.employee.code,
      name: r.employee.fullName,
      payType: r.employee.payType,
      payRate: r.employee.payRate,
      days: r.pay.days,
      units: r.pay.reg + r.pay.x3,
      leave: [r.pay.lp ? `ลาได้ค่าจ้าง ${r.pay.lp}` : "", r.pay.ul ? `ไม่รับค่าจ้าง ${r.pay.ul}` : ""].filter(Boolean).join(" · "),
      v: pick(r.pay as unknown as Record<string, unknown>),
      computed: pick((r.pay.computed ?? r.pay) as unknown as Record<string, unknown>),
      gross: r.pay.gross,
      net: r.pay.net,
      overridden: r.pay.overridden,
    };
  });
  const sum = (f: (r: (typeof rows)[number]) => number) => rows.reduce((n, r) => n + f(r), 0);
  const hr = can(actor, "payroll:read");
  const q = new URLSearchParams({ month, part: String(part) });

  return (
    <>
      <PageHeader
        title="เงินเดือน & สลิป"
        description={`${fmtMonth(Number(month.slice(0, 4)), Number(month.slice(5)))} · ${periodLabel(month, part)} · คำนวณจากเวลาทำงาน การลา OT และเงินเบิก แก้ตัวเลขรายคนได้`}
        actions={
          <>
            <Link href={`/print/payslips?${q}${type ? `&type=${type}` : ""}`} target="_blank" className={buttonClass("secondary")}>
              <Icon name="printer" size={16} /> พิมพ์สลิป
            </Link>
            {hr && can(actor, "report:export") && (
              <a href={`/api/payroll/export?${q}`} className={buttonClass("secondary")}>
                <Icon name="download" size={16} /> CSV
              </a>
            )}
          </>
        }
      />
      {hr && (
        <div className="mb-4 grid grid-cols-2 gap-3 lg:grid-cols-4">
          <Kpi label="จ่ายสุทธิรวม" value={fmtMoney(sum((r) => r.pay.net))} unit="บาท" accent="brand" />
          <Kpi label="รวมรายได้" value={fmtMoney(sum((r) => r.pay.gross))} unit="บาท" accent="success" />
          <Kpi label="OT" value={fmtMoney(sum((r) => r.pay.otAmt))} unit="บาท" />
          <Kpi label="คนในงวด" value={fmtNumber(rows.length)} unit="คน" hint={rows.some((r) => r.pay.overridden.length) ? `แก้ตัวเลขเอง ${rows.filter((r) => r.pay.overridden.length).length} คน` : undefined} />
        </div>
      )}
      <FilterBar basePath="/payroll">
        <FilterSelect label="เดือน" name="month" defaultValue={month} options={monthOptions(today)} />
        <FilterSelect label="งวด" name="part" defaultValue={String(part)} options={[{ value: "1", label: "งวด 1 (1–15)" }, { value: "2", label: "งวด 2 (16–สิ้นเดือน)" }, { value: "0", label: "ทั้งเดือน" }]} />
        {hr && <FilterSelect label="ประเภท" name="type" defaultValue={type} options={[{ value: "DAILY", label: "รายวัน" }, { value: "MONTHLY", label: "รายเดือน" }]} />}
      </FilterBar>
      <PayTable rows={view} month={month} part={part} canWrite={can(actor, "payroll:write")} />
      <p className="mt-2 text-xs text-muted">
        ประกันสังคม ภาษี กองทุน และเบี้ยขยันหักในงวด 2 จากยอดทั้งเดือน · ช่องสีเหลือง ✎ = ตัวเลขที่พิมพ์แก้เอง (ชี้เพื่อดูค่าที่ระบบคำนวณ)
      </p>
    </>
  );
}
