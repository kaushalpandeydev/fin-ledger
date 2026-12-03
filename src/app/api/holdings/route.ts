import { getDb } from "@/db/client";
import { getUserFxRateMinor, handleApiError, parseBody } from "@/lib/api-helpers";
import { jsonNoStore, requireAuthenticatedContext } from "@/lib/security/guards";
import { createHoldingSchema } from "@/lib/validation";
import { createUserHolding, listUserHoldings } from "@/services/holdings.service";

export async function GET(req: Request) {
  const auth = await requireAuthenticatedContext(req);
  if (!auth.ok) return auth.response;

  try {
    const db = getDb();
    const rate = getUserFxRateMinor(db, auth.session.uid);
    const holdings = listUserHoldings(db, auth.session.uid, rate);
    return jsonNoStore({ holdings, usdInrRateMinor: rate });
  } catch (err) {
    return handleApiError(err);
  }
}

export async function POST(req: Request) {
  const auth = await requireAuthenticatedContext(req);
  if (!auth.ok) return auth.response;

  try {
    const body = await parseBody(req, createHoldingSchema);
    const db = getDb();
    const rate = getUserFxRateMinor(db, auth.session.uid);
    const holding = createUserHolding(db, auth.session.uid, rate, body);
    return jsonNoStore({ holding }, { status: 201 });
  } catch (err) {
    return handleApiError(err);
  }
}
