import { getDb } from "@/db/client";
import { handleApiError, parseBody } from "@/lib/api-helpers";
import { jsonNoStore, requireAuthenticatedContext } from "@/lib/security/guards";
import { syncPreviewSchema } from "@/lib/validation";
import { previewEncryptedSyncImport } from "@/services/sync.service";

export async function POST(req: Request) {
  const auth = await requireAuthenticatedContext(req);
  if (!auth.ok) return auth.response;

  try {
    const body = await parseBody(req, syncPreviewSchema);
    const db = getDb();
    const preview = await previewEncryptedSyncImport(
      db,
      auth.session.uid,
      body.fileContent,
      body.passphrase
    );
    return jsonNoStore({ preview });
  } catch (err) {
    return handleApiError(err);
  }
}
