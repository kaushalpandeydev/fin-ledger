import { getDb } from "@/db/client";
import { getUserFxRateMinor, handleApiError, parseBody, uuidParamSchema } from "@/lib/api-helpers";
import { jsonNoStore, requireAuthenticatedContext } from "@/lib/security/guards";
import { createTransactionSchema } from "@/lib/validation";
import { createLedgerTransaction, listUserTransactions } from "@/services/ledger.service";

export async function GET(req: Request) {
  const auth = await requireAuthenticatedContext(req);
  if (!auth.ok) return auth.response;

  try {
    const url = new URL(req.url);
    const fromDate = url.searchParams.get("fromDate") || undefined;
    const toDate = url.searchParams.get("toDate") || undefined;
    const entryType = url.searchParams.get("entryType") || undefined;
    const rawAccountId = url.searchParams.get("accountId") || undefined;
    const accountId = rawAccountId ? uuidParamSchema.parse(rawAccountId) : undefined;
    const search = url.searchParams.get("search") || undefined;

    const db = getDb();
    const transactions = listUserTransactions(db, auth.session.uid, {
      fromDate,
      toDate,
      entryType,
      accountId,
      search,
    });
    return jsonNoStore({ transactions });
  } catch (err) {
    return handleApiError(err);
  }
}

export async function POST(req: Request) {
  const auth = await requireAuthenticatedContext(req);
  if (!auth.ok) return auth.response;

  try {
    const body = await parseBody(req, createTransactionSchema);
    const db = getDb();
    const rate = getUserFxRateMinor(db, auth.session.uid);
    const transaction = createLedgerTransaction(db, auth.session.uid, rate, body);
    return jsonNoStore({ transaction }, { status: 201 });
  } catch (err) {
    return handleApiError(err);
  }
}
