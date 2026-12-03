import { handleApiError, parseBody } from "@/lib/api-helpers";
import { checkRateLimit, getClientKey, jsonNoStore, verifyCsrfOrigin } from "@/lib/security/guards";
import { cookieOptions, createSessionToken } from "@/lib/security/session";
import { recoverSchema } from "@/lib/validation";
import { recoverUserPassword } from "@/services/auth.service";

export async function POST(req: Request) {
  if (!verifyCsrfOrigin(req)) {
    return jsonNoStore({ error: "Invalid request origin" }, { status: 403 });
  }
  const rate = checkRateLimit(getClientKey(req, "recover"), 10, 60_000);
  if (!rate.ok) {
    return jsonNoStore({ error: "Too many recovery attempts. Please wait." }, { status: 429 });
  }

  try {
    const body = await parseBody(req, recoverSchema);
    const user = await recoverUserPassword(body.userId, body.recoveryKey, body.newPassword);
    const { token, exp } = createSessionToken(user.uid, user.userId);
    const res = jsonNoStore({ user: { uid: user.uid, userId: user.userId } });
    res.cookies.set({ ...cookieOptions(exp), value: token });
    return res;
  } catch (err) {
    return handleApiError(err);
  }
}
