import { beforeEach, describe, expect, it } from "vitest";
import { prisma } from "@/lib/db";
import { deleteOrgNode, orgChart, rebuildWorkChart, saveOrgNode } from "@/services/org";
import { actors, makeEmployee, resetDb } from "./helpers";

describe("org chart", () => {
  let a: Awaited<ReturnType<typeof actors>>;
  beforeEach(async () => {
    await resetDb();
    a = await actors();
  });
  const add = (title: string, parentId: string | null = null) => saveOrgNode(a.admin, null, { chart: "MANAGEMENT", title, parentId }).then((r) => r.id);

  it("a box cannot go under itself or its own subordinates, nor under a box of another chart", async () => {
    const top = await add("กรรมการผู้จัดการ");
    const mid = await add("ผู้จัดการ", top);
    const low = await add("หัวหน้า", mid);
    await expect(saveOrgNode(a.admin, mid, { chart: "MANAGEMENT", title: "ผู้จัดการ", parentId: low })).rejects.toThrow("ใต้บังคับบัญชา");
    const other = (await saveOrgNode(a.admin, null, { chart: "INTERN", title: "พี่เลี้ยง" })).id;
    await expect(saveOrgNode(a.admin, low, { chart: "MANAGEMENT", title: "หัวหน้า", parentId: other })).rejects.toThrow();
  });

  it("deleting a box moves the boxes under it up; deleting with children removes the branch", async () => {
    const top = await add("กรรมการผู้จัดการ");
    const mid = await add("ผู้จัดการ", top);
    const low = await add("หัวหน้า", mid);
    await deleteOrgNode(a.admin, mid);
    expect((await prisma.orgNode.findUniqueOrThrow({ where: { id: low } })).parentId).toBe(top);
    expect((await deleteOrgNode(a.admin, top, true)).removed).toBe(2);
    expect(await prisma.orgNode.count()).toBe(0);
  });

  it("shows the linked employee's name; viewers need org:read, editing needs org:write", async () => {
    const e = await makeEmployee();
    await saveOrgNode(a.admin, null, { chart: "MANAGEMENT", title: "ผู้จัดการ", employeeId: e.id, personName: "ถูกล้าง" });
    const [n] = await orgChart(a.employee, "MANAGEMENT");
    expect(n.name).toBe(e.fullName);
    expect(n.personName).toBeNull();
    await expect(saveOrgNode(a.employee, null, { chart: "MANAGEMENT", title: "x" })).rejects.toThrow();
  });

  it("builds the work chart from departments, leaving the management chart alone", async () => {
    await add("กรรมการผู้จัดการ");
    await makeEmployee();
    await makeEmployee();
    await rebuildWorkChart(a.admin);
    expect(await prisma.orgNode.count({ where: { chart: "MANAGEMENT" } })).toBe(1);
    expect(await prisma.orgNode.count({ where: { chart: "WORK", employeeId: { not: null } } })).toBe(2);
  });
});
