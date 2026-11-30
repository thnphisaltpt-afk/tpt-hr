import { SettingsTabs } from "./settings-tabs";
import { requireActor } from "@/lib/auth/current";
import { can } from "@/lib/authz";

/** Settings area (SRS 17): sub-navigation shown only for sections the user may manage. */
export default async function SettingsLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  const actor = await requireActor();
  const tabs = [
    ...(can(actor, "settings:manage")
      ? [
          { href: "/settings", label: "ข้อมูลบริษัท" },
          { href: "/settings/master-data", label: "ข้อมูลพื้นฐาน" },
          { href: "/settings/document-codes", label: "รหัสเอกสาร" },
          { href: "/settings/data-cleanup", label: "ลบข้อมูล" },
        ]
      : []),
    ...(can(actor, "user:manage")
      ? [
          { href: "/settings/users", label: "ผู้ใช้งาน" },
          { href: "/settings/roles", label: "บทบาทและสิทธิ์" },
        ]
      : []),
    ...(can(actor, "backup:manage")
      ? [{ href: "/settings/backup", label: "สำรองข้อมูล" }]
      : []),
    { href: "/settings/manual", label: "คู่มือการใช้งาน" },
  ];
  return (
    <>
      <SettingsTabs tabs={tabs} />
      {children}
    </>
  );
}
