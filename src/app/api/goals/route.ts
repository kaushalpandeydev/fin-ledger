import { getDb } from "@/db/client";
import { getUserFxRateMinor, handleApiError, parseBody } from "@/lib/api-helpers";
import { jsonNoStore, requireAuthenticatedContext } from "@/lib/security/guards";
import { createGoalSchema } from "@/lib/validation";
import { createUserGoal, listGoalsWithProgress } from "@/services/goals.service";

export async function GET(req: Request) {
  const auth = await requireAuthenticatedContext(req);
  if (!auth.ok) return auth.response;

  try {
    const db = getDb();
    const rate = getUserFxRateMinor(db, auth.session.uid);
    const goals = listGoalsWithProgress(db, auth.session.uid, rate);
    return jsonNoStore({ goals });
  } catch (err) {
    return handleApiError(err);
  }
}

export async function POST(req: Request) {
  const auth = await requireAuthenticatedContext(req);
  if (!auth.ok) return auth.response;

  try {
    const body = await parseBody(req, createGoalSchema);
    const db = getDb();
    const goalId = createUserGoal(db, auth.session.uid, body);
    return jsonNoStore({ id: goalId }, { status: 201 });
  } catch (err) {
    return handleApiError(err);
  }
}
