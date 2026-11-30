import { beforeEach, describe, expect, it } from "vitest";
import { prisma } from "@/lib/db";
import { actorFromToken, login } from "@/lib/auth/session";
import { nextDocNo } from "@/lib/docnumber";
import { approveRequisition, createRequisition } from "@/services/requisition";
import { markRead, syncNotifications } from "@/services/notification";
import { createUser, resetUserPassword, updateRolePermissions, updateUser } from "@/services/user-admin";
import { createMaster, listDocFormats, updateCompany, updateDocFormat, updateMaster } from "@/services/settings";
import { POST as requisitionAction } from "@/app/api/requisitions/[id]/[action]/route";
import { POST as changePasswordRoute } from "@/app/api/auth/password/route";
import { actor, actors, makeMaterial, resetDb } from "./helpers";

let a: Awaited<ReturnType<typeof actors>>;
beforeEach(async () => {
  await resetDb();
  a = await actors();
});

const forUser = (userId: string) => prisma.notification.findMany({ where: { recipientId: userId, resolvedAt: null } });

describe("notifications (SRS 14)", () => {
  it("are derived from data, routed by role, never duplicated, and resolve/reopen with the condition", async () => {
    const m = await makeMaterial({ onHand: 5, min: 10 }); // low stock
    const req = await createRequisition(a.employee, { purpose: "x", submit: true, items: [{ materialId: m.id, requestedQty: 2 }] });

    await syncNotifications({ force: true });
    await syncNotifications({ force: true }); // reloading/syncing again must not duplicate (SRS 14.3)
    const warehouse = await forUser(a.warehouse.id);
    expect(warehouse.map((n) => n.type).sort()).toEqual(["LOW_STOCK"]);
    const manager = await forUser(a.manager.id);
    expect(manager.map((n) => n.type)).toContain("REQUISITION_PENDING_APPROVAL");
    expect((await forUser(a.employee.id)).map((n) => n.type)).not.toContain("REQUISITION_PENDING_APPROVAL"); // requester excluded
    expect(await prisma.notification.count({ where: { dedupeKey: `LOW_STOCK:${m.id}`, recipientId: a.warehouse.id } })).toBe(1);

    // Approving resolves the approval alert and raises "pending issue" for the warehouse.
    await approveRequisition(a.manager, req.id);
    const r = await syncNotifications({ force: true });
    expect(r.resolved).toBeGreaterThan(0);
    expect((await forUser(a.manager.id)).map((n) => n.type)).not.toContain("REQUISITION_PENDING_APPROVAL");
    expect((await forUser(a.warehouse.id)).map((n) => n.type).sort()).toEqual(["LOW_STOCK", "REQUISITION_PENDING_ISSUE"]);

    // Read → resolved (stock topped up) → comes back unread when stock drops again.
    const low = (await forUser(a.warehouse.id)).find((n) => n.type === "LOW_STOCK")!;
    await markRead(a.warehouse, [low.id]);
    await prisma.material.update({ where: { id: m.id }, data: { minQuantity: 1 } });
    await syncNotifications({ force: true });
    expect((await prisma.notification.findUniqueOrThrow({ where: { id: low.id } })).resolvedAt).not.toBeNull();
    await prisma.material.update({ where: { id: m.id }, data: { minQuantity: 10 } });
    await syncNotifications({ force: true });
    const back = await prisma.notification.findUniqueOrThrow({ where: { id: low.id } });
    expect([back.resolvedAt, back.readAt]).toEqual([null, null]);
  });

  it("users can only mark their own notifications read", async () => {
    await makeMaterial({ onHand: 0, min: 1 });
    await syncNotifications({ force: true });
    const theirs = await forUser(a.warehouse.id);
    expect(theirs[0].type).toBe("OUT_OF_STOCK");
    expect((await markRead(a.employee, theirs.map((n) => n.id))).updated).toBe(0);
  });
});

describe("user administration (SRS 16)", () => {
  it("new user gets a temporary password and can do nothing but change it", async () => {
    const created = await createUser(a.admin, { username: "somchai", fullName: "สมชาย ใหม่", roleCodes: ["WAREHOUSE"] });
    const s = await login("somchai", created.tempPassword, {});
    const cookie = `em_session=${s.token}`;
    const me = (await actorFromToken(s.token))!;
    expect(me.mustChangePassword).toBe(true);

    const blocked = await requisitionAction(new Request("http://t/api/requisitions/x/issue", { method: "POST", headers: { cookie }, body: "{}" }), {
      params: Promise.resolve({ id: "x", action: "issue" }),
    });
    expect(blocked.status).toBe(403);
    expect((await blocked.json()).error.code).toBe("PASSWORD_CHANGE_REQUIRED");

    const changed = await changePasswordRoute(
      new Request("http://t/api/auth/password", { method: "POST", headers: { cookie }, body: JSON.stringify({ currentPassword: created.tempPassword, newPassword: "Warehouse9" }) }),
      { params: Promise.resolve({}) },
    );
    expect(changed.status).toBe(200);
    expect((await actorFromToken(s.token))!.mustChangePassword).toBe(false);
    expect(await prisma.auditLog.count({ where: { action: "PERMISSION_CHANGE", refDocNo: "somchai" } })).toBe(1);
  });

  it("protects the last administrator and the acting admin's own account", async () => {
    await expect(updateUser(a.admin, a.admin.id, { fullName: "x", roleCodes: ["ADMIN"], isActive: false })).rejects.toMatchObject({ code: "SELF_DEACTIVATE" });
    await expect(updateUser(a.admin, a.admin.id, { fullName: "x", roleCodes: ["MANAGER"] })).rejects.toMatchObject({ code: "SELF_DEMOTE" });
    const second = await createUser(a.admin, { username: "admin2", fullName: "แอดมินสอง", roleCodes: ["ADMIN"] });
    const admin2 = await actor("admin2");
    await updateUser(admin2, a.admin.id, { fullName: "ผู้ดูแลระบบ", roleCodes: ["MANAGER"] }); // fine: admin2 remains
    await expect(updateUser(await actor("manager"), second.id, { fullName: "x", roleCodes: ["MANAGER"] })).rejects.toMatchObject({ status: 403 });
    // admin2 is now the only admin; nobody (with user:manage) can remove that role.
    await updateRolePermissions(admin2, "MANAGER", [...(await prisma.permission.findMany()).map((p) => p.code)]);
    const promotedManager = await actor("admin"); // former admin, now MANAGER with every permission
    await expect(updateUser(promotedManager, second.id, { fullName: "x", roleCodes: ["MANAGER"] })).rejects.toMatchObject({ code: "LAST_ADMIN" });
  });

  it("deactivating or resetting ends the user's sessions; reset forces a new password", async () => {
    const s = await login("employee", "Test1234", {});
    await resetUserPassword(a.admin, a.employee.id, "Temp1234");
    expect(await actorFromToken(s.token)).toBeNull();
    await expect(login("employee", "Test1234", {})).rejects.toMatchObject({ code: "INVALID_CREDENTIALS" });
    const s2 = await login("employee", "Temp1234", {});
    expect((await actorFromToken(s2.token))!.mustChangePassword).toBe(true);
    await updateUser(a.admin, a.employee.id, { fullName: "พนักงาน ทั่วไป", roleCodes: ["EMPLOYEE"], isActive: false });
    expect(await actorFromToken(s2.token)).toBeNull();
    await expect(login("employee", "Temp1234", { ip: "1.2.3.4" })).rejects.toMatchObject({ code: "INVALID_CREDENTIALS" });
  });

  it("role permission changes take effect immediately and are audited; ADMIN is fixed", async () => {
    await expect(updateRolePermissions(a.admin, "ADMIN", [])).rejects.toMatchObject({ code: "ADMIN_FIXED" });
    await updateRolePermissions(a.admin, "AUDITOR", ["report:read"]);
    const auditor = await actor("auditor");
    expect([...auditor.permissions]).toEqual(["report:read"]);
    const log = await prisma.auditLog.findFirstOrThrow({ where: { action: "PERMISSION_CHANGE", module: "role" } });
    expect((log.oldValue as { removed: string[] }).removed).toContain("audit:read");
    await expect(updateRolePermissions(a.admin, "AUDITOR", ["not:a-permission"])).rejects.toMatchObject({ code: "VALIDATION_ERROR" });
  });
});

describe("settings (SRS 17)", () => {
  it("company details, master data (unique code, deactivate instead of delete)", async () => {
    await updateCompany(a.admin, { name: "บริษัท ทดสอบ จำกัด", loanDueSoonDays: 5 });
    expect((await prisma.companySetting.findUniqueOrThrow({ where: { id: 1 } })).loanDueSoonDays).toBe(5);
    await expect(updateCompany(a.manager, { name: "x" })).rejects.toMatchObject({ status: 403 });

    const loc = await createMaster(a.admin, "locations", { code: "WH-C", name: "คลัง C" });
    await expect(createMaster(a.admin, "locations", { code: "WH-C", name: "ซ้ำ" })).rejects.toMatchObject({ code: "P2002" });
    await updateMaster(a.admin, "locations", loc.id, { code: "WH-C", name: "คลัง C", isActive: false });
    expect((await prisma.location.findUniqueOrThrow({ where: { id: loc.id } })).isActive).toBe(false);
    const sup = await createMaster(a.admin, "suppliers", { code: "SUP-9", name: "ร้านใหม่", phone: "02-000-0000" });
    expect((await prisma.supplier.findUniqueOrThrow({ where: { id: sup.id } })).phone).toBe("02-000-0000");
  });

  it("document formats change future numbers only and refuse clashes", async () => {
    await prisma.$transaction((tx) => nextDocNo(tx, "REQ")); // REQ-YYYY-0001 used
    await updateDocFormat(a.admin, "REQ", { prefix: "RQ", pattern: "{PREFIX}{YY}{MM}-{SEQ:3}" });
    const next = await prisma.$transaction((tx) => nextDocNo(tx, "REQ"));
    expect(next).toMatch(/^RQ\d{4}-002$/);
    expect((await listDocFormats()).find((r) => r.docType === "REQ")!.next).toMatch(/^RQ\d{4}-003$/);

    // Schema violations surface as ZodError here; the API layer maps them to 400 VALIDATION_ERROR.
    await expect(updateDocFormat(a.admin, "REQ", { prefix: "RQ", pattern: "{PREFIX}" })).rejects.toMatchObject({ name: "ZodError" }); // no {SEQ}
    await expect(updateDocFormat(a.admin, "REQ", { prefix: "R Q", pattern: "{PREFIX}-{SEQ}" })).rejects.toMatchObject({ name: "ZodError" });

    // A document number that already exists would block every new document → refused.
    await prisma.$executeRaw`UPDATE document_sequences SET last_number = 0 WHERE doc_type = 'REQ'`;
    const m = await makeMaterial({ onHand: 5 });
    const req = await createRequisition(a.employee, { purpose: "x", items: [{ materialId: m.id, requestedQty: 1 }] }); // takes RQ…-001
    await prisma.$executeRaw`UPDATE document_sequences SET last_number = 0 WHERE doc_type = 'REQ'`;
    await expect(updateDocFormat(a.admin, "REQ", { prefix: "RQ", pattern: "{PREFIX}{YY}{MM}-{SEQ:3}" })).rejects.toMatchObject({ code: "DOC_NUMBER_CLASH" });
    expect(req.docNo).toMatch(/^RQ\d{4}-001$/);

    // Material codes typed by hand are skipped in the preview, the same way issuing skips them.
    const typed = await makeMaterial();
    const { year } = (await import("@/lib/time")).tzParts(new Date());
    await prisma.material.update({ where: { id: typed.id }, data: { code: `MAT-${year}-0001` } });
    expect((await listDocFormats()).find((r) => r.docType === "MAT")!.next).toBe(`MAT-${year}-0002`);
  });
});
