import { getDb } from "@/db/client";
import { getUserFxRateMinor, handleApiError, uuidParamSchema } from "@/lib/api-helpers";
import { jsonNoStore, requireAuthenticatedContext } from "@/lib/security/guards";
import { deleteHoldingContribution } from "@/services/holdings.service";

export async function DELETE(
  req: Request,
  context: { params: Promise<{ contributionId: string }> }
) {
  const auth = await requireAuthenticatedContext(req);
  if (!auth.ok) return auth.response;

  try {
    const { contributionId } = await context.params;
    const validId = uuidParamSchema.parse(contributionId);
    const db = getDb();
    const rate = getUserFxRateMinor(db, auth.session.uid);
    const result = deleteHoldingContribution(db, auth.session.uid, rate, validId);
    return jsonNoStore(result);
  } catch (err) {
    return handleApiError(err);
  }
}
