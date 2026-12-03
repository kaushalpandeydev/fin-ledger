import { getDb } from "@/db/client";
import { handleApiError, parseBody } from "@/lib/api-helpers";
import { jsonNoStore, requireAuthenticatedContext } from "@/lib/security/guards";
import { syncCommitSchema } from "@/lib/validation";
import { commitEncryptedSyncImport } from "@/services/sync.service";

export async function POST(req: Request) {
  const auth = await requireAuthenticatedContext(req);
  if (!auth.ok) return auth.response;

  try {
    const body = await parseBody(req, syncCommitSchema);
    const db = getDb();
    const result = await commitEncryptedSyncImport(
      db,
      auth.session.uid,
      body.fileContent,
      body.passphrase,
      body.selectedKeys
    );
    return jsonNoStore({ result });
  } catch (err) {
    return handleApiError(err);
  }
}
