import { prisma } from "./db";

export type Option = { value: string; label: string };

/** Master-data dropdown options for forms and filters (active rows only). */
export async function masterOptions() {
  const [departments, sites, users] = await Promise.all([
    prisma.department.findMany({ where: { isActive: true }, orderBy: { name: "asc" } }),
    prisma.site.findMany({ where: { isActive: true }, orderBy: { name: "asc" } }),
    prisma.user.findMany({ where: { isActive: true }, orderBy: { fullName: "asc" }, select: { id: true, fullName: true } }),
  ]);
  return {
    departments: departments.map((d) => ({ value: d.id, label: d.name })),
    sites: sites.map((s) => ({ value: s.id, label: s.name })),
    users: users.map((u) => ({ value: u.id, label: u.fullName })),
  };
}

/** Employees still working, for pickers ("EMP001 · ชื่อ"). */
export async function employeeOptions(): Promise<Option[]> {
  const rows = await prisma.employee.findMany({
    where: { status: "ACTIVE" },
    orderBy: { code: "asc" },
    select: { id: true, code: true, fullName: true },
  });
  return rows.map((e) => ({ value: e.id, label: `${e.code} · ${e.fullName}` }));
}

/** Users holding a permission (e.g. approvers for ot:approve). */
export async function usersWithPermission(code: string): Promise<Option[]> {
  const users = await prisma.user.findMany({
    where: {
      isActive: true,
      roles: { some: { role: { permissions: { some: { permission: { code } } } } } },
    },
    orderBy: { fullName: "asc" },
    select: { id: true, fullName: true },
  });
  return users.map((u) => ({ value: u.id, label: u.fullName }));
}
