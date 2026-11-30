import type { Metadata } from "next";
import { PageHeader } from "@/components/ui/page-header";
import { requireActor } from "@/lib/auth/current";
import { can } from "@/lib/authz";
import { masterOptions } from "@/lib/options";
import { EmployeeForm } from "../employee-form";

export const metadata: Metadata = { title: "เพิ่มพนักงาน" };

export default async function NewEmployeePage() {
  const actor = await requireActor("employee:write");
  const opts = await masterOptions();
  return (
    <>
      <PageHeader title="เพิ่มพนักงาน" description="กรอกข้อมูลพนักงานใหม่ ระบบออกรหัสและ QR ลงเวลาให้อัตโนมัติ" />
      <EmployeeForm
        departments={opts.departments}
        sites={opts.sites}
        sensitive={can(actor, "employee:read_sensitive")}
        initial={{ code: "", fullName: "", nickname: "", position: "", positionAlt: "", departmentId: "", siteId: "", payType: "DAILY", payRate: "", allowance: "0", positionAllowance: "0", diligence: "0", noSocialSecurity: false, nationalId: "", birthDate: "", phone: "", address: "", hireDate: "" }}
      />
    </>
  );
}
