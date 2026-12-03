import { getDb } from "@/db/client";
import { handleApiError, parseBody } from "@/lib/api-helpers";
import { jsonNoStore, requireAuthenticatedContext } from "@/lib/security/guards";
import { createCategorySchema } from "@/lib/validation";
import { createUserCategory, listUserCategories } from "@/services/ledger.service";

export async function GET(req: Request) {
  const auth = await requireAuthenticatedContext(req);
  if (!auth.ok) return auth.response;

  try {
    const db = getDb();
    const categories = listUserCategories(db, auth.session.uid);
    return jsonNoStore({ categories });
  } catch (err) {
    return handleApiError(err);
  }
}

export async function POST(req: Request) {
  const auth = await requireAuthenticatedContext(req);
  if (!auth.ok) return auth.response;

  try {
    const body = await parseBody(req, createCategorySchema);
    const db = getDb();
    const category = createUserCategory(db, auth.session.uid, body);
    return jsonNoStore({ category }, { status: 201 });
  } catch (err) {
    return handleApiError(err);
  }
}
