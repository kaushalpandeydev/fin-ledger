import { getDb } from "@/db/client";
import { handleApiError, parseBody, uuidParamSchema } from "@/lib/api-helpers";
import { jsonNoStore, requireAuthenticatedContext } from "@/lib/security/guards";
import { updateAccountSchema } from "@/lib/validation";
import { deleteUserAccount, updateUserAccount } from "@/services/ledger.service";

export async function PATCH(req: Request, context: { params: Promise<{ id: string }> }) {
  const auth = await requireAuthenticatedContext(req);
  if (!auth.ok) return auth.response;

  try {
    const { id } = await context.params;
    const validId = uuidParamSchema.parse(id);
    const body = await parseBody(req, updateAccountSchema);
    const db = getDb();
    const account = updateUserAccount(db, auth.session.uid, validId, body);
    return jsonNoStore({ account });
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
    const result = deleteUserAccount(db, auth.session.uid, validId);
    return jsonNoStore(result);
  } catch (err) {
    return handleApiError(err);
  }
}
