import { getDb } from "@/db/client";
import { getUserFxRateMinor, handleApiError, parseBody, uuidParamSchema } from "@/lib/api-helpers";
import { jsonNoStore, requireAuthenticatedContext } from "@/lib/security/guards";
import { updateHoldingSchema } from "@/lib/validation";
import { deleteUserHolding, updateUserHolding } from "@/services/holdings.service";

export async function PATCH(req: Request, context: { params: Promise<{ id: string }> }) {
  const auth = await requireAuthenticatedContext(req);
  if (!auth.ok) return auth.response;

  try {
    const { id } = await context.params;
    const validId = uuidParamSchema.parse(id);
    const body = await parseBody(req, updateHoldingSchema);
    const db = getDb();
    const holding = updateUserHolding(db, auth.session.uid, validId, body);
    return jsonNoStore({ holding });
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
    const rate = getUserFxRateMinor(db, auth.session.uid);
    const result = deleteUserHolding(db, auth.session.uid, rate, validId);
    return jsonNoStore(result);
  } catch (err) {
    return handleApiError(err);
  }
}
