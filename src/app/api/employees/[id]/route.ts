import { withApi } from "@/lib/api";
import { employeeSchema, getEmployee, updateEmployee } from "@/services/employee";

export const GET = withApi({}, async ({ actor, params }) => getEmployee(actor, params.id));
export const PUT = withApi({ permission: "employee:write" }, async ({ actor, params, body }) => {
  const e = await updateEmployee(actor, params.id, await body(employeeSchema));
  return { id: e.id };
});
