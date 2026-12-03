import { handleApiError, parseBody } from "@/lib/api-helpers";
import { checkRateLimit, getClientKey, jsonNoStore, verifyCsrfOrigin } from "@/lib/security/guards";
import { cookieOptions, createSessionToken } from "@/lib/security/session";
import { signupSchema } from "@/lib/validation";
import { signupPrimaryUser } from "@/services/auth.service";

export async function POST(req: Request) {
  if (!verifyCsrfOrigin(req)) {
    return jsonNoStore({ error: "Invalid request origin" }, { status: 403 });
  }
  const rate = checkRateLimit(getClientKey(req, "signup"), 6, 60_000);
  if (!rate.ok) {
    return jsonNoStore({ error: "Too many attempts. Try again shortly." }, { status: 429 });
  }

  try {
    const body = await parseBody(req, signupSchema);
    const result = await signupPrimaryUser(body.userId, body.password);
    const { token, exp } = createSessionToken(result.uid, result.userId);
    const res = jsonNoStore(
      {
        user: { uid: result.uid, userId: result.userId },
        recoveryKey: result.recoveryKey,
      },
      { status: 201 }
    );
    res.cookies.set({ ...cookieOptions(exp), value: token });
    return res;
  } catch (err) {
    return handleApiError(err);
  }
}
