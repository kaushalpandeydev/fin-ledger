import crypto from "node:crypto";
import { cookies } from "next/headers";
import { getActiveVaultKey } from "./crypto";

export const SESSION_COOKIE_NAME = "fl_session";
const SESSION_TTL_MS = 12 * 60 * 60 * 1000;

export type SessionPayload = {
  jti: string;
  uid: string;
  userId: string;
  exp: number;
};

const globalSessions = globalThis as typeof globalThis & {
  __finledgerActiveJtis?: Set<string>;
};

function getSessionStore(): Set<string> {
  if (!globalSessions.__finledgerActiveJtis) {
    globalSessions.__finledgerActiveJtis = new Set<string>();
  }
  return globalSessions.__finledgerActiveJtis;
}

function getSigningKey(): Buffer | null {
  const vaultKey = getActiveVaultKey();
  if (!vaultKey) return null;
  return crypto.createHmac("sha256", Buffer.from(vaultKey, "hex")).update("fl-session-v1").digest();
}

function sign(encoded: string, key: Buffer): string {
  return crypto.createHmac("sha256", key).update(encoded).digest("base64url");
}

export function createSessionToken(uid: string, userId: string): { token: string; exp: number } {
  const key = getSigningKey();
  if (!key) {
    throw new Error("Vault must be unlocked before creating a session");
  }
  const jti = crypto.randomUUID();
  const exp = Date.now() + SESSION_TTL_MS;
  const payload: SessionPayload = { jti, uid, userId, exp };
  const encoded = Buffer.from(JSON.stringify(payload), "utf8").toString("base64url");
  const sig = sign(encoded, key);
  getSessionStore().add(jti);
  return { token: `${encoded}.${sig}`, exp };
}

export function verifySessionToken(token: string): SessionPayload | null {
  const key = getSigningKey();
  if (!key) return null;
  const parts = token.split(".");
  if (parts.length !== 2) return null;
  const [encoded, sig] = parts;
  const expected = sign(encoded, key);
  const sigBuf = Buffer.from(sig);
  const expBuf = Buffer.from(expected);
  if (sigBuf.length !== expBuf.length || !crypto.timingSafeEqual(sigBuf, expBuf)) {
    return null;
  }
  try {
    const parsed = JSON.parse(Buffer.from(encoded, "base64url").toString("utf8")) as SessionPayload;
    if (!parsed.jti || !parsed.uid || !parsed.userId || parsed.exp < Date.now()) {
      return null;
    }
    if (!getSessionStore().has(parsed.jti)) {
      return null;
    }
    return parsed;
  } catch {
    return null;
  }
}

export function revokeSession(jti: string): void {
  getSessionStore().delete(jti);
}

export function activeSessionCount(): number {
  return getSessionStore().size;
}

export async function getSessionFromCookies(): Promise<SessionPayload | null> {
  const store = await cookies();
  const raw = store.get(SESSION_COOKIE_NAME)?.value;
  if (!raw) return null;
  return verifySessionToken(raw);
}

export function cookieOptions(expMs: number) {
  return {
    name: SESSION_COOKIE_NAME,
    httpOnly: true,
    sameSite: "lax" as const,
    path: "/",
    secure: process.env.APP_TLS === "true",
    expires: new Date(expMs),
  };
}
