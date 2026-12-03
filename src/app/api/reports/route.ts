import { getDb } from "@/db/client";
import { handleApiError } from "@/lib/api-helpers";
import { jsonNoStore, requireAuthenticatedContext } from "@/lib/security/guards";
import { reportsQuerySchema } from "@/lib/validation";
import { getReportsData } from "@/services/reports.service";

export async function GET(req: Request) {
  const auth = await requireAuthenticatedContext(req);
  if (!auth.ok) return auth.response;

  try {
    const url = new URL(req.url);
    const raw: Record<string, string> = {};
    for (const key of [
      "mode",
      "month",
      "fromDate",
      "toDate",
      "investmentScope",
      "expenseScope",
      "compareMode",
      "compareMonth",
      "pastAggregateStat",
      "expenseCategoryId",
    ]) {
      const val = url.searchParams.get(key);
      if (val !== null && val !== "") {
        raw[key] = val;
      }
    }

    const parsed = reportsQuerySchema.parse(raw);
    const db = getDb();
    const report = getReportsData(db, auth.session.uid, parsed);
    return jsonNoStore({ report });
  } catch (err) {
    return handleApiError(err);
  }
}
