import type { Metadata } from "next";
import { PageHeader } from "@/components/ui/page-header";
import { requireActor } from "@/lib/auth/current";
import { prisma } from "@/lib/db";
import { CompanyForm } from "./company-form";

export const metadata: Metadata = { title: "ตั้งค่าระบบ" };

export default async function CompanySettingsPage() {
  await requireActor("settings:manage");
  const c = await prisma.companySetting.findUnique({ where: { id: 1 } });
  return (
    <>
      <PageHeader
        title="ข้อมูลบริษัท"
        description="แสดงบนหัวรายงานที่พิมพ์ และใช้กำหนดค่าการแจ้งเตือน"
      />
      <CompanyForm
        initial={{
          name: c?.name ?? "",
          address: c?.address ?? "",
          addressNo: c?.addressNo ?? "",
          moo: c?.moo ?? "",
          road: c?.road ?? "",
          subdistrict: c?.subdistrict ?? "",
          district: c?.district ?? "",
          province: c?.province ?? "",
          postalCode: c?.postalCode ?? "",
          phone: c?.phone ?? "",
          contactName: c?.contactName ?? "",
          contactPosition: c?.contactPosition ?? "",
          email: c?.email ?? "",
          taxId: c?.taxId ?? "",
          reportFooter: c?.reportFooter ?? "",
          logoId: c?.logoId ?? "",
          siteName: c?.siteName ?? "",
          siteLogoId: c?.siteLogoId ?? "",
          loanDueSoonDays: String(c?.loanDueSoonDays ?? 2),
        }}
        allowSelfApproval={c?.allowSelfApproval ?? false}
      />
    </>
  );
}
