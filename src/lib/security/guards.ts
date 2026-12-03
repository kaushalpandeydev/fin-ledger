import { NextResponse } from "next/server";
import { getActiveVaultKey } from "./crypto";
import { getSessionFromCookies, type SessionPayload } from "./session";

type RateBucket = { timestamps: number[] };

const globalRate = globalThis as typeof globalThis & {
  __finledgerRateMap?: Map<string, RateBucket>;
};

function getRateMap(): Map<string, RateBucket> {
  if (!globalRate.__finledgerRateMap) {
    globalRate.__finledgerRateMap = new Map<string, RateBucket>();
  }
  return globalRate.__finledgerRateMap;
}

export function jsonNoStore<T>(data: T, init?: ResponseInit): NextResponse<T> {
  const res = NextResponse.json(data, init);
  res.headers.set("Cache-Control", "no-store, no-cache, must-revalidate, max-age=0");
  res.headers.set("Pragma", "no-cache");
  return res;
}

export function checkRateLimit(key: string, maxRequests = 12, windowMs = 60_000): { ok: boolean; retryAfterSec?: number } {
  const now = Date.now();
  const map = getRateMap();
  const bucket = map.get(key) ?? { timestamps: [] };
  bucket.timestamps = bucket.timestamps.filter((t) => now - t < windowMs);
  if (bucket.timestamps.length >= maxRequests) {
    const oldest = bucket.timestamps[0];
    const retryAfterSec = Math.max(1, Math.ceil((windowMs - (now - oldest)) / 1000));
    map.set(key, bucket);
    return { ok: false, retryAfterSec };
  }
  bucket.timestamps.push(now);
  map.set(key, bucket);
  return { ok: true };
}

export function getClientKey(req: Request, suffix = ""): string {
  const forwarded = req.headers.get("x-forwarded-for")?.split(",")[0]?.trim() || "local";
  return `${forwarded}:${suffix}`;
}

export function verifyCsrfOrigin(req: Request): boolean {
  const method = req.method.toUpperCase();
  if (method === "GET" || method === "HEAD" || method === "OPTIONS") {
    return true;
  }
  const origin = req.headers.get("origin");
  const host = req.headers.get("host");
  if (!origin) {
    const referer = req.headers.get("referer");
    if (!referer) return false;
    try {
      const refUrl = new URL(referer);
      return Boolean(host && refUrl.host === host);
    } catch {
      return false;
    }
  }
  try {
    const originUrl = new URL(origin);
    if (process.env.APP_ORIGIN) {
      const allowed = new URL(process.env.APP_ORIGIN);
      if (originUrl.origin === allowed.origin) return true;
    }
    return Boolean(host && originUrl.host === host);
  } catch {
    return false;
  }
}

export async function requireAuthenticatedContext(
  req: Request
): Promise<{ ok: true; session: SessionPayload } | { ok: false; response: NextResponse }> {
  if (!verifyCsrfOrigin(req)) {
    return { ok: false, response: jsonNoStore({ error: "Invalid request origin" }, { status: 403 }) };
  }
  if (!getActiveVaultKey()) {
    return { ok: false, response: jsonNoStore({ error: "Vault is locked. Please sign in." }, { status: 423 }) };
  }
  const session = await getSessionFromCookies();
  if (!session) {
    return { ok: false, response: jsonNoStore({ error: "Unauthorized" }, { status: 401 }) };
  }
  return { ok: true, session };
}
