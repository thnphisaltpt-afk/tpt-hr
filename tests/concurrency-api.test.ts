import { beforeEach, describe, expect, it } from "vitest";
import { prisma } from "@/lib/db";
import { approveRequisition, createRequisition, issueRequisition } from "@/services/requisition";
import { acceptMaterialReturn, createMaterialReturn } from "@/services/material-return";
import { POST as login } from "@/app/api/auth/login/route";
import { POST as requisitionAction } from "@/app/api/requisitions/[id]/[action]/route";
import { GET as listRequisitions } from "@/app/api/requisitions/route";
import { actors, ledger, makeMaterial, onHand, twinOnHand, resetDb, TEST_PASSWORD } from "./helpers";

let a: Awaited<ReturnType<typeof actors>>;
beforeEach(async () => {
  await resetDb();
  a = await actors();
});

async function approved(qty: number, onHandQty: number, materialId?: string) {
  const m = materialId ? { id: materialId } : await makeMaterial({ onHand: onHandQty });
  const req = await createRequisition(a.employee, { purpose: "x", submit: true, items: [{ materialId: m.id, requestedQty: qty }] });
  await approveRequisition(a.manager, req.id);
  return { m, req, itemId: req.items[0].id };
}

describe("Test 13: concurrent stock operations", () => {
  it("two clerks issuing the same requisition at once cannot over-issue", async () => {
    const { m, req, itemId } = await approved(10, 100);
    const results = await Promise.allSettled([
      issueRequisition(a.warehouse, req.id, { lines: [{ itemId, qty: 10 }] }),
      issueRequisition(a.warehouse2, req.id, { lines: [{ itemId, qty: 10 }] }),
    ]);
    expect(results.filter((r) => r.status === "fulfilled")).toHaveLength(1);
    expect(await onHand(m.id)).toBe("90");
    expect((await ledger(m.id)).filter((r) => r.type === "ISSUE")).toHaveLength(1);
  });

  it("two requisitions competing for the last units: one wins, stock never goes negative", async () => {
    const m = await makeMaterial({ onHand: 10 });
    const r1 = await approved(7, 0, m.id);
    const r2 = await approved(7, 0, m.id);
    const results = await Promise.allSettled([
      issueRequisition(a.warehouse, r1.req.id, { lines: [{ itemId: r1.itemId, qty: 7 }] }),
      issueRequisition(a.warehouse2, r2.req.id, { lines: [{ itemId: r2.itemId, qty: 7 }] }),
    ]);
    const failed = results.filter((r): r is PromiseRejectedResult => r.status === "rejected");
    expect(failed).toHaveLength(1);
    expect(failed[0].reason).toMatchObject({ code: "INSUFFICIENT_STOCK" });
    expect(await onHand(m.id)).toBe("3");
  });

  it("parallel accepts of the same return add stock once", async () => {
    const { m, req, itemId } = await approved(10, 50);
    await issueRequisition(a.warehouse, req.id, { lines: [{ itemId, qty: 10 }] });
    const ret = await createMaterialReturn(a.employee, { requisitionId: req.id, items: [{ requisitionItemId: itemId, returnQty: 4 }] });
    const input = { items: [{ itemId: ret.items[0].id, acceptedQty: 4, condition: "USABLE" as const }] };
    const results = await Promise.allSettled([acceptMaterialReturn(a.warehouse, ret.id, input), acceptMaterialReturn(a.warehouse2, ret.id, input)]);
    expect(results.filter((r) => r.status === "fulfilled")).toHaveLength(1);
    expect(await onHand(m.id)).toBe("40");
    expect(await twinOnHand(m.id)).toBe("4"); // reusable leftovers are stocked on the twin, once
  });
});

async function cookieFor(username: string) {
  const res = await login(new Request("http://test/api/auth/login", { method: "POST", body: JSON.stringify({ username, password: TEST_PASSWORD }) }));
  expect(res.status).toBe(200);
  return res.headers.get("set-cookie")!.split(";")[0];
}

const call = (id: string, action: string, body: unknown, cookie?: string, headers: Record<string, string> = {}) =>
  requisitionAction(
    new Request(`http://test/api/requisitions/${id}/${action}`, {
      method: "POST",
      body: JSON.stringify(body),
      headers: { "content-type": "application/json", ...(cookie ? { cookie } : {}), ...headers },
    }),
    { params: Promise.resolve({ id, action }) },
  );

describe("Test 12: permissions are enforced by the API, not the UI", () => {
  it("rejects unauthenticated and unauthorised calls; allows the right role", async () => {
    const { m, req, itemId } = await approved(5, 20);

    expect((await call(req.id, "issue", { lines: [{ itemId, qty: 5 }] })).status).toBe(401);

    const employee = await cookieFor("employee");
    const denied = await call(req.id, "issue", { lines: [{ itemId, qty: 5 }] }, employee);
    expect(denied.status).toBe(403);
    expect((await denied.json()).error.code).toBe("FORBIDDEN");

    const auditor = await cookieFor("auditor");
    expect((await call(req.id, "approve", {}, auditor)).status).toBe(403);
    expect(await onHand(m.id)).toBe("20");

    const warehouse = await cookieFor("warehouse");
    expect((await call(req.id, "issue", { lines: [{ itemId, qty: 5 }] }, warehouse)).status).toBe(200);
    expect(await onHand(m.id)).toBe("15");
  });

  it("wrong password is refused and audited without revealing which part was wrong", async () => {
    const res = await login(new Request("http://test/api/auth/login", { method: "POST", body: JSON.stringify({ username: "admin", password: "nope" }) }));
    expect(res.status).toBe(401);
    expect((await res.json()).error.message).toBe("ชื่อผู้ใช้หรือรหัสผ่านไม่ถูกต้อง");
    expect(await prisma.auditLog.count({ where: { action: "LOGIN_FAILED" } })).toBe(1);
  });

  it("employees only see their own requisitions", async () => {
    const m = await makeMaterial({ onHand: 10 });
    await createRequisition(a.employee, { purpose: "ของฉัน", items: [{ materialId: m.id, requestedQty: 1 }] });
    await createRequisition(a.manager, { purpose: "ของผู้จัดการ", items: [{ materialId: m.id, requestedQty: 1 }] });
    const res = await listRequisitions(new Request("http://test/api/requisitions", { headers: { cookie: await cookieFor("employee") } }), {
      params: Promise.resolve({}),
    });
    const body = await res.json();
    expect(body.total).toBe(1);
    expect(body.items[0].purpose).toBe("ของฉัน");
  });

  it("validation errors return 400 with field details and no internals", async () => {
    const { req } = await approved(5, 20);
    const res = await call(req.id, "issue", { lines: [{ itemId: "x", qty: -1 }] }, await cookieFor("warehouse"));
    expect(res.status).toBe(400);
    const body = await res.json();
    expect(body.error.code).toBe("VALIDATION_ERROR");
    expect(JSON.stringify(body)).not.toMatch(/prisma|stack|at /i);
  });
});

describe("Idempotency-Key (duplicate submit protection at API level)", () => {
  it("replays the first result instead of issuing twice", async () => {
    const { m, req, itemId } = await approved(10, 100);
    const cookie = await cookieFor("warehouse");
    const headers = { "idempotency-key": "issue-abc-1" };
    const first = await call(req.id, "issue", { lines: [{ itemId, qty: 4 }] }, cookie, headers);
    const second = await call(req.id, "issue", { lines: [{ itemId, qty: 4 }] }, cookie, headers);
    expect(first.status).toBe(200);
    expect(second.status).toBe(200);
    expect(second.headers.get("idempotent-replay")).toBe("true");
    expect(await onHand(m.id)).toBe("96");
  });
});
