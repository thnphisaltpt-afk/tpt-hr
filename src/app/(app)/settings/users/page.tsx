import type { Metadata } from "next";
import { PageHeader } from "@/components/ui/page-header";
import Link from "next/link";
import { Kpi, Panel } from "@/components/ui/command";
import { fmtDateTime, fmtNumber } from "@/lib/format";
import { requireActor } from "@/lib/auth/current";
import { prisma } from "@/lib/db";
import { masterOptions } from "@/lib/options";
import { listUsers } from "@/services/user-admin";
import { UserManager } from "./user-manager";

export const metadata: Metadata = { title: "ผู้ใช้งาน" };

export default async function UsersPage() {
  const actor = await requireActor("user:manage");
  const [users, roles, opts] = await Promise.all([
    listUsers(),
    prisma.role.findMany({ orderBy: { name: "asc" } }),
    masterOptions(),
  ]);
  const lastBackup = await prisma.backupJob.findFirst({
    where: { kind: "BACKUP", status: "SUCCEEDED" },
    orderBy: { startedAt: "desc" },
    select: { startedAt: true },
  });
  const activeUsers = users.filter((u) => u.isActive);
  const roleCount = new Map<string, number>();
  for (const u of activeUsers)
    for (const r of u.roles)
      roleCount.set(r.role.code, (roleCount.get(r.role.code) ?? 0) + 1);
  return (
    <>
      <PageHeader
        title="ผู้ใช้งาน"
        description="เพิ่มผู้ใช้ กำหนดบทบาท ปิดการใช้งาน และออกรหัสผ่านชั่วคราวเมื่อผู้ใช้ลืมรหัสผ่าน"
      />
      <div className="mb-4 grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-4">
        <Kpi
          label="บัญชีเปิดใช้งาน"
          value={`${fmtNumber(activeUsers.length)} / ${fmtNumber(users.length)}`}
          unit="บัญชี"
          icon="user"
          tone="success"
          hint="ไม่นับบัญชีที่ปิดใช้งานแล้ว"
        />
        <Kpi
          href="/settings/roles"
          label="บทบาทในระบบ"
          value={fmtNumber(roles.length)}
          unit="บทบาท"
          icon="lock"
          tone="info"
          hint="กำหนดสิทธิ์ได้ที่แท็บบทบาทและสิทธิ์"
        />
        <Kpi
          label="ต้องเปลี่ยนรหัสผ่าน"
          value={fmtNumber(
            activeUsers.filter((u) => u.mustChangePassword).length,
          )}
          unit="บัญชี"
          icon="alert"
          tone="warning"
          hint="ยังใช้รหัสผ่านชั่วคราวอยู่"
        />
        <Kpi
          href="/settings/backup"
          label="สำรองข้อมูลล่าสุด"
          value={
            lastBackup
              ? fmtDateTime(lastBackup.startedAt)
                  .split(" ")
                  .slice(0, 2)
                  .join(" ")
              : "-"
          }
          icon="download"
          tone="brand"
          hint={
            lastBackup
              ? fmtDateTime(lastBackup.startedAt)
              : "ยังไม่เคยสำรองผ่านหน้าเว็บ"
          }
        />
      </div>
      <div className="grid items-start gap-4 xl:grid-cols-[minmax(0,1fr)_19rem]">
        <div className="min-w-0">
          <UserManager
            selfId={actor.id}
            roles={roles.map((r) => ({ value: r.code, label: r.name }))}
            departments={opts.departments}
            users={users.map((u) => ({
              id: u.id,
              username: u.username,
              fullName: u.fullName,
              email: u.email ?? "",
              departmentId: u.departmentId ?? "",
              departmentName: u.department?.name ?? "",
              roleCodes: u.roles.map((r) => r.role.code),
              roleNames: u.roles.map((r) => r.role.name),
              isActive: u.isActive,
              mustChangePassword: u.mustChangePassword,
              lastLoginAt: u.lastLoginAt?.toISOString() ?? null,
            }))}
          />
        </div>
        <Panel
          icon="lock"
          tone="info"
          title="บทบาทและจำนวนผู้ใช้"
          subtitle="นับเฉพาะบัญชีที่เปิดใช้งาน"
        >
          <ul className="divide-y divide-line/70 text-[13px]">
            {roles.map((r) => (
              <li key={r.id} className="flex justify-between gap-2 py-1.5">
                <span className="min-w-0 truncate">{r.name}</span>
                <span className="shrink-0 font-mono font-semibold">
                  {fmtNumber(roleCount.get(r.code) ?? 0)}
                </span>
              </li>
            ))}
          </ul>
          <Link
            href="/settings/roles"
            className="mt-3 block text-[13px] font-medium text-brand-ink hover:underline"
          >
            แก้ไขสิทธิ์ของบทบาท
          </Link>
        </Panel>
      </div>
    </>
  );
}
