import { getActiveVaultKey, readKeyring } from "@/lib/security/crypto";
import { jsonNoStore } from "@/lib/security/guards";
import { getSessionFromCookies } from "@/lib/security/session";
import { getPublicUserProfile } from "@/services/auth.service";

export async function GET() {
  const keyring = readKeyring();
  const hasSetup = Boolean(keyring && keyring.entries.length > 0);
  if (!getActiveVaultKey()) {
    return jsonNoStore({ authenticated: false, hasSetup });
  }
  const session = await getSessionFromCookies();
  if (!session) {
    return jsonNoStore({ authenticated: false, hasSetup });
  }
  const user = getPublicUserProfile(session.uid);
  if (!user) {
    return jsonNoStore({ authenticated: false, hasSetup });
  }
  return jsonNoStore({ authenticated: true, hasSetup, user });
}
