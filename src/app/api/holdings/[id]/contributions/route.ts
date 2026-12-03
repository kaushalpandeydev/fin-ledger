import { getDb } from "@/db/client";
import { getUserFxRateMinor, handleApiError, parseBody, uuidParamSchema } from "@/lib/api-helpers";
import { jsonNoStore, requireAuthenticatedContext } from "@/lib/security/guards";
import { createContributionSchema } from "@/lib/validation";
import { addHoldingContribution, listHoldingContributions } from "@/services/holdings.service";

export async function GET(req: Request, context: { params: Promise<{ id: string }> }) {
  const auth = await requireAuthenticatedContext(req);
  if (!auth.ok) return auth.response;

  try {
    const { id } = await context.params;
    const validId = uuidParamSchema.parse(id);
    const db = getDb();
    const contributions = listHoldingContributions(db, auth.session.uid, validId);
    return jsonNoStore({ contributions });
  } catch (err) {
    return handleApiError(err);
  }
}

export async function POST(req: Request, context: { params: Promise<{ id: string }> }) {
  const auth = await requireAuthenticatedContext(req);
  if (!auth.ok) return auth.response;

  try {
    const { id } = await context.params;
    const validId = uuidParamSchema.parse(id);
    const body = await parseBody(req, createContributionSchema);
    const db = getDb();
    const rate = getUserFxRateMinor(db, auth.session.uid);
    const contribution = addHoldingContribution(db, auth.session.uid, rate, validId, body);
    return jsonNoStore({ contribution }, { status: 201 });
  } catch (err) {
    return handleApiError(err);
  }
}
