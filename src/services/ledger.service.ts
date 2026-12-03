import crypto from "node:crypto";
import { and, desc, eq, gte, lte, or, sql } from "drizzle-orm";
import type { AppDb } from "@/db/client";
import { accounts, categories, transactions } from "@/db/schema";
import { convertToInrMinor, toMinorUnits, type CurrencyCode } from "@/lib/money";
import { canAccessResource } from "@/lib/security/permissions";

export class DomainError extends Error {
  status: number;
  constructor(message: string, status = 400) {
    super(message);
    this.status = status;
  }
}

export function listUserAccounts(db: AppDb, uid: string) {
  return db
    .select()
    .from(accounts)
    .where(and(eq(accounts.ownerId, uid), eq(accounts.isArchived, 0)))
    .orderBy(accounts.category, accounts.name)
    .all();
}

export function createUserAccount(
  db: AppDb,
  uid: string,
  input: {
    name: string;
    category: string;
    institution: string;
    currency: CurrencyCode;
    balance: number;
    interestRatePct: number;
    maturityDate?: string | null;
    visibility: "personal" | "shared";
  }
) {
  const row = {
    id: crypto.randomUUID(),
    ownerId: uid,
    visibility: input.visibility,
    name: input.name,
    category: input.category,
    institution: input.institution,
    currency: input.currency,
    balanceMinor: toMinorUnits(input.balance),
    interestRateBps: Math.round(input.interestRatePct * 100),
    maturityDate: input.maturityDate ?? null,
    isArchived: 0,
    createdAt: new Date().toISOString(),
  };
  db.insert(accounts).values(row).run();
  return row;
}

export function updateUserAccount(
  db: AppDb,
  uid: string,
  accountId: string,
  input: {
    name?: string;
    institution?: string;
    balance?: number;
    interestRatePct?: number;
    maturityDate?: string | null;
    isArchived?: boolean;
  }
) {
  const existing = db.select().from(accounts).where(eq(accounts.id, accountId)).get();
  if (!existing || !canAccessResource(uid, existing, "write")) {
    throw new DomainError("Account not found", 404);
  }
  const updates: Partial<typeof accounts.$inferInsert> = {};
  if (input.name !== undefined) updates.name = input.name;
  if (input.institution !== undefined) updates.institution = input.institution;
  if (input.balance !== undefined) updates.balanceMinor = toMinorUnits(input.balance);
  if (input.interestRatePct !== undefined) updates.interestRateBps = Math.round(input.interestRatePct * 100);
  if (input.maturityDate !== undefined) updates.maturityDate = input.maturityDate;
  if (input.isArchived !== undefined) updates.isArchived = input.isArchived ? 1 : 0;

  db.update(accounts).set(updates).where(eq(accounts.id, accountId)).run();
  return db.select().from(accounts).where(eq(accounts.id, accountId)).get();
}

export function deleteUserAccount(db: AppDb, uid: string, accountId: string) {
  const existing = db.select().from(accounts).where(eq(accounts.id, accountId)).get();
  if (!existing || !canAccessResource(uid, existing, "write")) {
    throw new DomainError("Account not found", 404);
  }
  const used = db
    .select({ count: sql<number>`count(*)` })
    .from(transactions)
    .where(
      sql`${transactions.sourceAccountId} = ${accountId} OR ${transactions.destinationAccountId} = ${accountId}`
    )
    .get();

  if ((used?.count ?? 0) > 0) {
    db.update(accounts).set({ isArchived: 1 }).where(eq(accounts.id, accountId)).run();
    return { archived: true };
  }
  db.delete(accounts).where(eq(accounts.id, accountId)).run();
  return { deleted: true };
}

const BACKFILL_CATEGORIES = [
  { name: "Life Insurance", kind: "expense", monthlyBudgetMinor: 0 },
  { name: "Health Insurance", kind: "expense", monthlyBudgetMinor: 0 },
];

export function listUserCategories(db: AppDb, uid: string) {
  const existing = db
    .select()
    .from(categories)
    .where(eq(categories.ownerId, uid))
    .orderBy(categories.name)
    .all();

  const existingLower = new Set(existing.map((c) => `${c.kind}:${c.name.toLowerCase()}`));
  const missing = BACKFILL_CATEGORIES.filter(
    (c) => !existingLower.has(`${c.kind}:${c.name.toLowerCase()}`)
  );

  if (missing.length > 0) {
    for (const c of missing) {
      db.insert(categories)
        .values({
          id: crypto.randomUUID(),
          ownerId: uid,
          name: c.name,
          kind: c.kind,
          monthlyBudgetMinor: c.monthlyBudgetMinor,
        })
        .run();
    }
    return db.select().from(categories).where(eq(categories.ownerId, uid)).orderBy(categories.name).all();
  }

  return existing;
}

export function createUserCategory(
  db: AppDb,
  uid: string,
  input: { name: string; kind: "expense" | "income"; monthlyBudget: number }
) {
  const existing = db.select().from(categories).where(eq(categories.ownerId, uid)).all();
  const duplicate = existing.find(
    (c) => c.kind === input.kind && c.name.toLowerCase() === input.name.trim().toLowerCase()
  );
  if (duplicate) return duplicate;

  const row = {
    id: crypto.randomUUID(),
    ownerId: uid,
    name: input.name.trim(),
    kind: input.kind,
    monthlyBudgetMinor: toMinorUnits(input.monthlyBudget),
  };
  db.insert(categories).values(row).run();
  return row;
}

function amountInAccountCurrency(
  amountMinor: number,
  txCurrency: CurrencyCode,
  accountCurrency: CurrencyCode,
  usdInrRateMinor: number
): number {
  if (txCurrency === accountCurrency) return amountMinor;
  if (txCurrency === "USD" && accountCurrency === "INR") {
    return convertToInrMinor(amountMinor, "USD", usdInrRateMinor);
  }
  return Math.round((amountMinor * 100) / usdInrRateMinor);
}

export function listUserTransactions(
  db: AppDb,
  uid: string,
  filters: {
    fromDate?: string;
    toDate?: string;
    entryType?: string;
    accountId?: string;
    search?: string;
    limit?: number;
  } = {}
) {
  const conditions = [eq(transactions.ownerId, uid)];
  if (filters.fromDate) conditions.push(gte(transactions.occurredAt, filters.fromDate));
  if (filters.toDate) conditions.push(lte(transactions.occurredAt, filters.toDate));
  if (filters.entryType && filters.entryType !== "all") {
    conditions.push(eq(transactions.entryType, filters.entryType));
  }
  if (filters.accountId) {
    const acctCond = or(
      eq(transactions.sourceAccountId, filters.accountId),
      eq(transactions.destinationAccountId, filters.accountId)
    );
    if (acctCond) conditions.push(acctCond);
  }

  const rows = db
    .select()
    .from(transactions)
    .where(and(...conditions))
    .orderBy(desc(transactions.occurredAt), desc(transactions.createdAt))
    .limit(Math.min(filters.limit ?? 200, 500))
    .all();

  if (!filters.search) return rows;
  const q = filters.search.toLowerCase();
  return rows.filter((r) => r.note.toLowerCase().includes(q));
}

export function createLedgerTransaction(
  db: AppDb,
  uid: string,
  usdInrRateMinor: number,
  input: {
    entryType: "expense" | "salary_credit" | "adjustment" | "expense_refund" | "saving" | "transfer";
    amount: number;
    currency: CurrencyCode;
    occurredAt: string;
    sourceAccountId?: string | null;
    destinationAccountId?: string | null;
    categoryId?: string | null;
    note: string;
    visibility: "personal" | "shared";
  }
) {
  const amountMinor = toMinorUnits(input.amount);

  return db.transaction((tx) => {
    let sourceAcct = null;
    let destAcct = null;

    if (input.sourceAccountId) {
      sourceAcct = tx.select().from(accounts).where(eq(accounts.id, input.sourceAccountId)).get();
      if (!sourceAcct || !canAccessResource(uid, sourceAcct, "write")) {
        throw new DomainError("Invalid source account", 404);
      }
    }
    if (input.destinationAccountId) {
      destAcct = tx.select().from(accounts).where(eq(accounts.id, input.destinationAccountId)).get();
      if (!destAcct || !canAccessResource(uid, destAcct, "write")) {
        throw new DomainError("Invalid destination account", 404);
      }
    }
    if (input.categoryId) {
      const cat = tx.select().from(categories).where(eq(categories.id, input.categoryId)).get();
      if (!cat || cat.ownerId !== uid) {
        throw new DomainError("Invalid category", 404);
      }
    }

    if (sourceAcct && (input.entryType === "expense" || input.entryType === "transfer" || input.entryType === "saving")) {
      const delta = amountInAccountCurrency(
        amountMinor,
        input.currency,
        sourceAcct.currency as CurrencyCode,
        usdInrRateMinor
      );
      tx.update(accounts)
        .set({ balanceMinor: sourceAcct.balanceMinor - delta })
        .where(eq(accounts.id, sourceAcct.id))
        .run();
    }

    if (
      destAcct &&
      (input.entryType === "salary_credit" ||
        input.entryType === "adjustment" ||
        input.entryType === "expense_refund" ||
        input.entryType === "transfer" ||
        input.entryType === "saving")
    ) {
      const delta = amountInAccountCurrency(
        amountMinor,
        input.currency,
        destAcct.currency as CurrencyCode,
        usdInrRateMinor
      );
      tx.update(accounts)
        .set({ balanceMinor: destAcct.balanceMinor + delta })
        .where(eq(accounts.id, destAcct.id))
        .run();
    }

    const row = {
      id: crypto.randomUUID(),
      ownerId: uid,
      visibility: input.visibility,
      entryType: input.entryType,
      amountMinor,
      currency: input.currency,
      occurredAt: input.occurredAt,
      sourceAccountId: input.sourceAccountId ?? null,
      destinationAccountId: input.destinationAccountId ?? null,
      categoryId: input.categoryId ?? null,
      note: input.note,
      createdAt: new Date().toISOString(),
    };
    tx.insert(transactions).values(row).run();
    return row;
  });
}

export function deleteLedgerTransaction(db: AppDb, uid: string, usdInrRateMinor: number, txId: string) {
  return db.transaction((tx) => {
    const existing = tx.select().from(transactions).where(eq(transactions.id, txId)).get();
    if (!existing || !canAccessResource(uid, existing, "write")) {
      throw new DomainError("Transaction not found", 404);
    }

    const txCurr = existing.currency as CurrencyCode;

    if (existing.sourceAccountId && ["expense", "transfer", "saving"].includes(existing.entryType)) {
      const src = tx.select().from(accounts).where(eq(accounts.id, existing.sourceAccountId)).get();
      if (src) {
        const delta = amountInAccountCurrency(existing.amountMinor, txCurr, src.currency as CurrencyCode, usdInrRateMinor);
        tx.update(accounts).set({ balanceMinor: src.balanceMinor + delta }).where(eq(accounts.id, src.id)).run();
      }
    }

    if (
      existing.destinationAccountId &&
      ["salary_credit", "adjustment", "expense_refund", "transfer", "saving"].includes(existing.entryType)
    ) {
      const dst = tx.select().from(accounts).where(eq(accounts.id, existing.destinationAccountId)).get();
      if (dst) {
        const delta = amountInAccountCurrency(existing.amountMinor, txCurr, dst.currency as CurrencyCode, usdInrRateMinor);
        tx.update(accounts).set({ balanceMinor: dst.balanceMinor - delta }).where(eq(accounts.id, dst.id)).run();
      }
    }

    tx.delete(transactions).where(eq(transactions.id, txId)).run();
    return { deleted: true };
  });
}

export function updateLedgerTransaction(
  db: AppDb,
  uid: string,
  txId: string,
  input: {
    entryType?: "salary_credit" | "adjustment" | "expense_refund";
    categoryId?: string | null;
    note?: string;
  }
) {
  const existing = db.select().from(transactions).where(eq(transactions.id, txId)).get();
  if (!existing || !canAccessResource(uid, existing, "write")) {
    throw new DomainError("Transaction not found", 404);
  }

  const updates: Partial<typeof transactions.$inferInsert> = {};

  if (input.entryType !== undefined && input.entryType !== existing.entryType) {
    const creditTypes = ["salary_credit", "adjustment", "expense_refund"];
    if (!creditTypes.includes(existing.entryType)) {
      throw new DomainError("Only credit entries can switch types", 400);
    }
    updates.entryType = input.entryType;
  }

  if (input.categoryId !== undefined) {
    if (input.categoryId !== null) {
      const cat = db.select().from(categories).where(eq(categories.id, input.categoryId)).get();
      if (!cat || cat.ownerId !== uid) {
        throw new DomainError("Invalid category", 404);
      }
    }
    updates.categoryId = input.categoryId;
  }

  if (input.note !== undefined) {
    updates.note = input.note;
  }

  if (Object.keys(updates).length > 0) {
    db.update(transactions).set(updates).where(eq(transactions.id, txId)).run();
  }

  return db.select().from(transactions).where(eq(transactions.id, txId)).get();
}
