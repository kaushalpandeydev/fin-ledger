import { eq } from "drizzle-orm";
import { ZodError, z } from "zod";
import type { AppDb } from "@/db/client";
import { users } from "@/db/schema";
import { jsonNoStore } from "@/lib/security/guards";
import { AuthError } from "@/services/auth.service";
import { DomainError } from "@/services/ledger.service";

export const uuidParamSchema = z.string().uuid();

export async function parseBody<TSchema extends z.ZodTypeAny>(
  req: Request,
  schema: TSchema
): Promise<z.output<TSchema>> {
  const raw = await req.json();
  return schema.parse(raw);
}

export function handleApiError(err: unknown) {
  if (err instanceof ZodError) {
    return jsonNoStore(
      { error: err.issues[0]?.message || "Invalid input" },
      { status: 400 }
    );
  }
  if (err instanceof AuthError || err instanceof DomainError) {
    return jsonNoStore({ error: err.message }, { status: err.status });
  }
  if (err instanceof SyntaxError) {
    return jsonNoStore({ error: "Invalid JSON payload" }, { status: 400 });
  }
  return jsonNoStore({ error: "Request failed" }, { status: 500 });
}

export function getUserFxRateMinor(db: AppDb, uid: string): number {
  const user = db.select({ rate: users.usdInrRateMinor }).from(users).where(eq(users.id, uid)).get();
  return user?.rate ?? 8400;
}
