import type { Metadata } from "next";
import { PageHeader } from "@/components/ui/page-header";
import { requireActor } from "@/lib/auth/current";
import { prisma } from "@/lib/db";
import { PERMISSIONS } from "@/lib/permissions";
import { RoleMatrix } from "./role-matrix";

export const metadata: Metadata = { title: "บทบาทและสิทธิ์" };

export default async function RolesPage() {
  await requireActor("user:manage");
  const roles = await prisma.role.findMany({
    orderBy: { name: "asc" },
    include: {
      permissions: { include: { permission: true } },
      _count: { select: { users: true } },
    },
  });
  return (
    <>
      <PageHeader
        title="บทบาทและสิทธิ์"
        description="กำหนดว่าแต่ละบทบาททำอะไรได้ ระบบตรวจสิทธิ์ที่เซิร์ฟเวอร์ทุกครั้ง การเปลี่ยนแปลงมีผลทันทีและถูกบันทึกในประวัติ"
      />
      <RoleMatrix
        permissions={Object.entries(PERMISSIONS).map(([code, label]) => ({
          code,
          label,
        }))}
        roles={roles.map((r) => ({
          code: r.code,
          name: r.name,
          users: r._count.users,
          permissions: r.permissions.map((p) => p.permission.code),
        }))}
      />
    </>
  );
}
