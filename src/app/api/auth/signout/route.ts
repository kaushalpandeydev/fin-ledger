import { closeEncryptedDb } from "@/db/client";
import { jsonNoStore, verifyCsrfOrigin } from "@/lib/security/guards";
import {
  activeSessionCount,
  getSessionFromCookies,
  revokeSession,
  SESSION_COOKIE_NAME,
} from "@/lib/security/session";
import { lockVaultIfEmpty } from "@/services/auth.service";

export async function POST(req: Request) {
  if (!verifyCsrfOrigin(req)) {
    return jsonNoStore({ error: "Invalid request origin" }, { status: 403 });
  }
  const session = await getSessionFromCookies();
  if (session) {
    revokeSession(session.jti);
  }
  if (activeSessionCount() === 0) {
    closeEncryptedDb();
  }
  lockVaultIfEmpty(activeSessionCount());

  const res = jsonNoStore({ ok: true });
  res.cookies.set({
    name: SESSION_COOKIE_NAME,
    value: "",
    httpOnly: true,
    sameSite: "lax",
    path: "/",
    expires: new Date(0),
  });
  return res;
}
