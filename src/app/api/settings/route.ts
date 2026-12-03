import { eq } from "drizzle-orm";
import { getDb } from "@/db/client";
import { partnerLinks, users } from "@/db/schema";
import { handleApiError, parseBody } from "@/lib/api-helpers";
import { toMinorUnits } from "@/lib/money";
import { jsonNoStore, requireAuthenticatedContext } from "@/lib/security/guards";
import { updateSettingsSchema } from "@/lib/validation";
import { getPublicUserProfile } from "@/services/auth.service";

export async function GET(req: Request) {
  const auth = await requireAuthenticatedContext(req);
  if (!auth.ok) return auth.response;

  try {
    const profile = getPublicUserProfile(auth.session.uid);
    return jsonNoStore({ profile });
  } catch (err) {
    return handleApiError(err);
  }
}

export async function PATCH(req: Request) {
  const auth = await requireAuthenticatedContext(req);
  if (!auth.ok) return auth.response;

  try {
    const body = await parseBody(req, updateSettingsSchema);
    const db = getDb();
    const now = new Date().toISOString();

    db.transaction((tx) => {
      const userUpdates: Partial<typeof users.$inferInsert> = {};
      if (body.primaryCurrency !== undefined) userUpdates.primaryCurrency = body.primaryCurrency;
      if (body.usdInrRate !== undefined) userUpdates.usdInrRateMinor = toMinorUnits(body.usdInrRate);
      if (Object.keys(userUpdates).length > 0) {
        tx.update(users).set(userUpdates).where(eq(users.id, auth.session.uid)).run();
      }

      if (body.shareMode !== undefined || body.permissions !== undefined) {
        const currentLink = tx
          .select()
          .from(partnerLinks)
          .where(eq(partnerLinks.ownerUserId, auth.session.uid))
          .get();
        const prevPerms = currentLink ? JSON.parse(currentLink.permissionsJson || "{}") : {};
        const nextPerms = { ...prevPerms, ...(body.permissions ?? {}) };
        tx.update(partnerLinks)
          .set({
            shareMode: body.shareMode ?? currentLink?.shareMode ?? "revoked",
            permissionsJson: JSON.stringify(nextPerms),
            updatedAt: now,
          })
          .where(eq(partnerLinks.ownerUserId, auth.session.uid))
          .run();
      }
    });

    const profile = getPublicUserProfile(auth.session.uid);
    return jsonNoStore({ profile });
  } catch (err) {
    return handleApiError(err);
  }
}
