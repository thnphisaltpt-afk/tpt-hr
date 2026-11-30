import { withApi } from "@/lib/api";
import { deleteTraining, trainingUpdateSchema, updateTraining } from "@/services/training";

export const PUT = withApi({ permission: "training:write" }, async ({ actor, params, body }) => updateTraining(actor, params.id, await body(trainingUpdateSchema)));
export const DELETE = withApi({ permission: "training:write" }, async ({ actor, params }) => deleteTraining(actor, params.id));
