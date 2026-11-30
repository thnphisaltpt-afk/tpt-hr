import type { Metadata } from "next";
import { PageHeader } from "@/components/ui/page-header";
import { requireActor } from "@/lib/auth/current";
import { can } from "@/lib/authz";
import { dateInput } from "@/lib/format";
import { masterOptions } from "@/lib/options";
import { getEmployee } from "@/services/employee";
import { EmployeeForm } from "../../employee-form";

export const metadata: Metadata = { title: "แก้ไขแฟ้มพนักงาน" };

export default async function EditEmployeePage({ params }: { params: Promise<{ id: string }> }) {
  const actor = await requireActor("employee:write");
  const { id } = await params;
  const [e, opts] = await Promise.all([getEmployee(actor, id), masterOptions()]);
  const d = (x: Date | null) => dateInput(x ? new Date(x) : null) ?? "";
  return (
    <>
      <PageHeader title={`แก้ไข ${e.code} · ${e.fullName}`} description="การแก้ไขทุกครั้งบันทึกในประวัติการดำเนินการ" />
      <EmployeeForm
        id={e.id}
        departments={opts.departments}
        sites={opts.sites}
        sensitive={can(actor, "employee:read_sensitive")}
        initial={{
          code: e.code,
          fullName: e.fullName,
          nickname: e.nickname ?? "",
          position: e.position ?? "",
          positionAlt: e.positionAlt ?? "",
          departmentId: e.department?.id ?? "",
          siteId: e.site?.id ?? "",
          payType: e.payType,
          payRate: e.payRate ?? "0",
          allowance: e.allowance ?? "0",
          positionAllowance: e.positionAllowance ?? "0",
          diligence: e.diligence ?? "0",
          noSocialSecurity: e.noSocialSecurity,
          nationalId: e.nationalId ?? "",
          birthDate: d(e.birthDate),
          phone: e.phone ?? "",
          address: e.address ?? "",
          hireDate: d(e.hireDate),
        }}
      />
    </>
  );
}
