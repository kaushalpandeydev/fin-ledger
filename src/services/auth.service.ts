import crypto from "node:crypto";
import { hash, verify } from "@node-rs/argon2";
import { eq } from "drizzle-orm";
import { openEncryptedDbWithKey, getDb } from "@/db/client";
import { categories, partnerLinks, users } from "@/db/schema";
import {
  clearActiveVaultKey,
  findKeyringEntry,
  generateRecoveryKey,
  generateVaultKeyHex,
  readKeyring,
  setActiveVaultKey,
  unwrapVaultKey,
  upsertKeyringEntry,
  wrapVaultKey,
} from "@/lib/security/crypto";

const DEFAULT_EXPENSE_CATEGORIES = [
  { name: "Groceries", kind: "expense", budget: 1200000 },
  { name: "Housing & Rent", kind: "expense", budget: 3000000 },
  { name: "Dining Out", kind: "expense", budget: 600000 },
  { name: "Utilities & Bills", kind: "expense", budget: 500000 },
  { name: "Transport", kind: "expense", budget: 400000 },
  { name: "Healthcare", kind: "expense", budget: 300000 },
  { name: "Life Insurance", kind: "expense", budget: 0 },
  { name: "Health Insurance", kind: "expense", budget: 0 },
  { name: "Shopping", kind: "expense", budget: 500000 },
  { name: "Monthly Salary", kind: "income", budget: 0 },
];

export async function signupPrimaryUser(userId: string, password: string) {
  const existingKeyring = readKeyring();
  if (existingKeyring && existingKeyring.entries.length > 0) {
    throw new AuthError("Primary account already exists. Please sign in.", 409);
  }

  const vaultKeyHex = generateVaultKeyHex();
  const recoveryKey = generateRecoveryKey();
  const passwordHash = await hash(password);

  const userEntry = wrapVaultKey(userId, vaultKeyHex, password);
  const recoveryEntry = wrapVaultKey(`recovery:${userId}`, vaultKeyHex, recoveryKey);

  upsertKeyringEntry(userEntry);
  upsertKeyringEntry(recoveryEntry);

  const { db } = openEncryptedDbWithKey(vaultKeyHex);
  const uid = crypto.randomUUID();
  const now = new Date().toISOString();

  db.transaction((tx) => {
    tx.insert(users)
      .values({
        id: uid,
        userId,
        passwordHash,
        primaryCurrency: "INR",
        usdInrRateMinor: 8400,
        createdAt: now,
      })
      .run();

    tx.insert(partnerLinks)
      .values({
        id: crypto.randomUUID(),
        ownerUserId: uid,
        shareMode: "revoked",
        permissionsJson: JSON.stringify({
          myInvestments: "none",
          sharedInvestments: "read",
          sharedGoals: "read",
          expenses: "none",
        }),
        status: "inactive",
        updatedAt: now,
      })
      .run();

    for (const cat of DEFAULT_EXPENSE_CATEGORIES) {
      tx.insert(categories)
        .values({
          id: crypto.randomUUID(),
          ownerId: uid,
          name: cat.name,
          kind: cat.kind,
          monthlyBudgetMinor: cat.budget,
        })
        .run();
    }
  });

  setActiveVaultKey(vaultKeyHex);
  return { uid, userId, recoveryKey };
}

export async function signinUser(userId: string, password: string) {
  const entry = findKeyringEntry(userId);
  if (!entry) {
    throw new AuthError("Invalid credentials", 401);
  }
  const vaultKeyHex = unwrapVaultKey(entry, password);
  if (!vaultKeyHex) {
    throw new AuthError("Invalid credentials", 401);
  }

  const { db } = openEncryptedDbWithKey(vaultKeyHex);
  const user = db.select().from(users).where(eq(users.userId, userId)).get();
  if (!user) {
    throw new AuthError("Invalid credentials", 401);
  }

  const valid = await verify(user.passwordHash, password);
  if (!valid) {
    throw new AuthError("Invalid credentials", 401);
  }

  setActiveVaultKey(vaultKeyHex);
  return { uid: user.id, userId: user.userId };
}

export async function recoverUserPassword(userId: string, recoveryKey: string, newPassword: string) {
  const entry = findKeyringEntry(`recovery:${userId}`);
  if (!entry) {
    throw new AuthError("Invalid recovery credentials", 401);
  }
  const vaultKeyHex = unwrapVaultKey(entry, recoveryKey.trim().toUpperCase());
  if (!vaultKeyHex) {
    throw new AuthError("Invalid recovery credentials", 401);
  }

  const { db } = openEncryptedDbWithKey(vaultKeyHex);
  const user = db.select().from(users).where(eq(users.userId, userId)).get();
  if (!user) {
    throw new AuthError("Invalid recovery credentials", 401);
  }

  const newHash = await hash(newPassword);
  db.update(users).set({ passwordHash: newHash }).where(eq(users.id, user.id)).run();
  upsertKeyringEntry(wrapVaultKey(userId, vaultKeyHex, newPassword));
  setActiveVaultKey(vaultKeyHex);

  return { uid: user.id, userId: user.userId };
}

export function getPublicUserProfile(uid: string) {
  const db = getDb();
  const user = db.select().from(users).where(eq(users.id, uid)).get();
  if (!user) return null;
  const link = db.select().from(partnerLinks).where(eq(partnerLinks.ownerUserId, uid)).get();
  return {
    uid: user.id,
    userId: user.userId,
    primaryCurrency: user.primaryCurrency,
    usdInrRate: user.usdInrRateMinor / 100,
    sharing: link
      ? {
          shareMode: link.shareMode,
          permissions: JSON.parse(link.permissionsJson || "{}"),
          status: link.status,
        }
      : { shareMode: "revoked", permissions: {}, status: "inactive" },
  };
}

export function lockVaultIfEmpty(remainingSessions: number): void {
  if (remainingSessions <= 0) {
    clearActiveVaultKey();
  }
}

export class AuthError extends Error {
  status: number;
  constructor(message: string, status = 400) {
    super(message);
    this.status = status;
  }
}
