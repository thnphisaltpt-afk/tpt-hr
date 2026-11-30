import { withApi } from "@/lib/api";
import { createTraining, trainingCreateSchema } from "@/services/training";

export const POST = withApi({ permission: "training:write" }, async ({ actor, body }) => createTraining(actor, await body(trainingCreateSchema)));
