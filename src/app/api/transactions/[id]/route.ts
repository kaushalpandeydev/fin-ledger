import { getDb } from "@/db/client";
import { getUserFxRateMinor, handleApiError, parseBody, uuidParamSchema } from "@/lib/api-helpers";
import { jsonNoStore, requireAuthenticatedContext } from "@/lib/security/guards";
import { updateTransactionSchema } from "@/lib/validation";
import { deleteLedgerTransaction, updateLedgerTransaction } from "@/services/ledger.service";

export async function PATCH(req: Request, context: { params: Promise<{ id: string }> }) {
  const auth = await requireAuthenticatedContext(req);
  if (!auth.ok) return auth.response;

  try {
    const { id } = await context.params;
    const validId = uuidParamSchema.parse(id);
    const parsed = await parseBody(req, updateTransactionSchema);
    const db = getDb();
    const transaction = updateLedgerTransaction(db, auth.session.uid, validId, parsed);
    return jsonNoStore({ transaction });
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
    const result = deleteLedgerTransaction(db, auth.session.uid, rate, validId);
    return jsonNoStore(result);
  } catch (err) {
    return handleApiError(err);
  }
}
