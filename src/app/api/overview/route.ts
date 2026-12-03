import { getDb } from "@/db/client";
import { handleApiError } from "@/lib/api-helpers";
import { jsonNoStore, requireAuthenticatedContext } from "@/lib/security/guards";
import { getDashboardOverview } from "@/services/overview.service";

export async function GET(req: Request) {
  const auth = await requireAuthenticatedContext(req);
  if (!auth.ok) return auth.response;

  try {
    const url = new URL(req.url);
    const month = url.searchParams.get("month") || undefined;
    const db = getDb();
    const overview = getDashboardOverview(db, auth.session.uid, month);
    return jsonNoStore({ overview });
  } catch (err) {
    return handleApiError(err);
  }
}
