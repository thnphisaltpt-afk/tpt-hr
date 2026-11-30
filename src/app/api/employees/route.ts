import { withApi } from "@/lib/api";
import { createEmployee, employeeSchema } from "@/services/employee";

export const POST = withApi({ permission: "employee:write" }, async ({ actor, body }) => {
  const e = await createEmployee(actor, await body(employeeSchema));
  return { id: e.id, code: e.code };
});
