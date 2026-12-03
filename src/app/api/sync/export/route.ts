import { NextResponse } from "next/server";
import { getDb } from "@/db/client";
import { handleApiError, parseBody } from "@/lib/api-helpers";
import { requireAuthenticatedContext } from "@/lib/security/guards";
import { syncExportSchema } from "@/lib/validation";
import { exportEncryptedSyncFile } from "@/services/sync.service";

export async function POST(req: Request) {
  const auth = await requireAuthenticatedContext(req);
  if (!auth.ok) return auth.response;

  try {
    const body = await parseBody(req, syncExportSchema);
    const db = getDb();
    const encrypted = await exportEncryptedSyncFile(db, auth.session.uid, body.passphrase);
    const stamp = new Date().toISOString().slice(0, 10);
    return new NextResponse(encrypted, {
      status: 200,
      headers: {
        "Content-Type": "application/json; charset=utf-8",
        "Content-Disposition": `attachment; filename="finledger-sync-${stamp}.flsync"`,
        "Cache-Control": "no-store, no-cache, must-revalidate, max-age=0",
      },
    });
  } catch (err) {
    return handleApiError(err);
  }
}
