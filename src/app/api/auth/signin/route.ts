import { handleApiError, parseBody } from "@/lib/api-helpers";
import { checkRateLimit, getClientKey, jsonNoStore, verifyCsrfOrigin } from "@/lib/security/guards";
import { cookieOptions, createSessionToken } from "@/lib/security/session";
import { signinSchema } from "@/lib/validation";
import { signinUser } from "@/services/auth.service";

export async function POST(req: Request) {
  if (!verifyCsrfOrigin(req)) {
    return jsonNoStore({ error: "Invalid request origin" }, { status: 403 });
  }
  const rate = checkRateLimit(getClientKey(req, "signin"), 10, 60_000);
  if (!rate.ok) {
    return jsonNoStore({ error: "Too many login attempts. Please wait." }, { status: 429 });
  }

  try {
    const body = await parseBody(req, signinSchema);
    const user = await signinUser(body.userId, body.password);
    const { token, exp } = createSessionToken(user.uid, user.userId);
    const res = jsonNoStore({ user: { uid: user.uid, userId: user.userId } });
    res.cookies.set({ ...cookieOptions(exp), value: token });
    return res;
  } catch (err) {
    return handleApiError(err);
  }
}
