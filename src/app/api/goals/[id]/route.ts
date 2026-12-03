import { getDb } from "@/db/client";
import { handleApiError, parseBody, uuidParamSchema } from "@/lib/api-helpers";
import { jsonNoStore, requireAuthenticatedContext } from "@/lib/security/guards";
import { updateGoalSchema } from "@/lib/validation";
import { deleteUserGoal, updateUserGoal } from "@/services/goals.service";

export async function PATCH(req: Request, context: { params: Promise<{ id: string }> }) {
  const auth = await requireAuthenticatedContext(req);
  if (!auth.ok) return auth.response;

  try {
    const { id } = await context.params;
    const validId = uuidParamSchema.parse(id);
    const body = await parseBody(req, updateGoalSchema);
    const db = getDb();
    const result = updateUserGoal(db, auth.session.uid, validId, body);
    return jsonNoStore(result);
  } catch (err) {
    return handleApiError(err);
  }
}

export async function DELETE(req: Request, context: { params: Promise<{ id: string }> }) {
  const auth = await requireAuthenticatedContext(req);
  if (!auth.ok) return auth.response;

  try {
    const { id } = await context.params;
    const validId = uuidParamSchema.parse(id);
    const db = getDb();
    const result = deleteUserGoal(db, auth.session.uid, validId);
    return jsonNoStore(result);
  } catch (err) {
    return handleApiError(err);
  }
}
