import { getDb } from "@/db/client";
import { handleApiError, parseBody } from "@/lib/api-helpers";
import { jsonNoStore, requireAuthenticatedContext } from "@/lib/security/guards";
import { createAccountSchema } from "@/lib/validation";
import { createUserAccount, listUserAccounts } from "@/services/ledger.service";

export async function GET(req: Request) {
  const auth = await requireAuthenticatedContext(req);
  if (!auth.ok) return auth.response;

  try {
    const db = getDb();
    const accounts = listUserAccounts(db, auth.session.uid);
    return jsonNoStore({ accounts });
  } catch (err) {
    return handleApiError(err);
  }
}

export async function POST(req: Request) {
  const auth = await requireAuthenticatedContext(req);
  if (!auth.ok) return auth.response;

  try {
    const body = await parseBody(req, createAccountSchema);
    const db = getDb();
    const account = createUserAccount(db, auth.session.uid, body);
    return jsonNoStore({ account }, { status: 201 });
  } catch (err) {
    return handleApiError(err);
  }
}
