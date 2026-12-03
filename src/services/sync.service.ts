import { eq } from "drizzle-orm";
import type { AppDb } from "@/db/client";
import {
  accounts,
  categories,
  goalLinks,
  goals,
  holdings,
  investmentContributions,
  transactions,
  users,
} from "@/db/schema";
import { convertAmountBetweenCurrencies, type VaultStoreSnapshot } from "@/lib/core/accounting";
import { decryptSyncEnvelope, encryptSyncEnvelope } from "@/lib/core/sync-crypto";
import { buildCategoryRemap, buildSyncPreview, type FlSyncPayload } from "@/lib/core/sync-engine";
import type { CurrencyCode } from "@/lib/money";
import { DomainError } from "./ledger.service";

export function loadUserVaultSnapshot(db: AppDb, uid: string): {
  profile: { userId: string; primaryCurrency: "INR" | "USD"; usdInrRateMinor: number };
  store: VaultStoreSnapshot;
} {
  const user = db.select().from(users).where(eq(users.id, uid)).get();
  if (!user) throw new DomainError("User not found", 404);

  const userAccounts = db.select().from(accounts).where(eq(accounts.ownerId, uid)).all();
  const userCategories = db.select().from(categories).where(eq(categories.ownerId, uid)).all();
  const userTransactions = db.select().from(transactions).where(eq(transactions.ownerId, uid)).all();
  const userHoldings = db.select().from(holdings).where(eq(holdings.ownerId, uid)).all();
  const userContribs = db
    .select()
    .from(investmentContributions)
    .where(eq(investmentContributions.ownerId, uid))
    .all();
  const userGoals = db.select().from(goals).where(eq(goals.ownerId, uid)).all();
  const goalIds = new Set(userGoals.map((g) => g.id));
  const userGoalLinks = db
    .select()
    .from(goalLinks)
    .all()
    .filter((l) => goalIds.has(l.goalId));

  return {
    profile: {
      userId: user.userId,
      primaryCurrency: user.primaryCurrency as "INR" | "USD",
      usdInrRateMinor: user.usdInrRateMinor,
    },
    store: {
      accounts: userAccounts,
      categories: userCategories,
      transactions: userTransactions,
      holdings: userHoldings,
      contributions: userContribs,
      goals: userGoals,
      goalLinks: userGoalLinks,
    },
  };
}

export async function exportEncryptedSyncFile(db: AppDb, uid: string, passphrase: string): Promise<string> {
  const { profile, store } = loadUserVaultSnapshot(db, uid);
  const payload: FlSyncPayload = {
    schemaVersion: 1,
    exportedAt: new Date().toISOString(),
    sourceDevice: "mac-docker",
    userProfile: profile,
    data: store,
  };
  return encryptSyncEnvelope(payload, passphrase);
}

export async function previewEncryptedSyncImport(
  db: AppDb,
  uid: string,
  rawEnvelope: string,
  passphrase: string
) {
  const payload = await decryptSyncEnvelope<FlSyncPayload>(rawEnvelope, passphrase);
  if (payload?.schemaVersion !== 1 || !payload.data) {
    throw new DomainError("Unsupported sync payload version", 400);
  }
  const { profile, store } = loadUserVaultSnapshot(db, uid);
  return buildSyncPreview(store, payload, profile.usdInrRateMinor);
}

export async function commitEncryptedSyncImport(
  db: AppDb,
  uid: string,
  rawEnvelope: string,
  passphrase: string,
  selectedKeys: string[]
) {
  const payload = await decryptSyncEnvelope<FlSyncPayload>(rawEnvelope, passphrase);
  if (payload?.schemaVersion !== 1 || !payload.data) {
    throw new DomainError("Unsupported sync payload version", 400);
  }

  const selected = new Set(selectedKeys);
  const { profile, store } = loadUserVaultSnapshot(db, uid);
  const categoryRemap = buildCategoryRemap(store, payload);

  const existingCatIds = new Set(store.categories.map((c) => c.id));
  const existingAcctIds = new Set(store.accounts.map((a) => a.id));
  const existingHoldIds = new Set(store.holdings.map((h) => h.id));
  const existingTxIds = new Set(store.transactions.map((t) => t.id));
  const existingContribIds = new Set(store.contributions.map((c) => c.id));
  const existingGoalIds = new Set(store.goals.map((g) => g.id));

  let added = 0;
  let updated = 0;

  db.transaction((tx) => {
    for (const c of payload.data.categories) {
      if (!selected.has(`category:${c.id}`)) continue;
      if (existingCatIds.has(c.id) || categoryRemap[c.id]) continue;
      tx.insert(categories)
        .values({
          id: c.id,
          ownerId: uid,
          name: c.name,
          kind: c.kind,
          monthlyBudgetMinor: c.monthlyBudgetMinor,
        })
        .run();
      existingCatIds.add(c.id);
      added++;
    }

    for (const a of payload.data.accounts) {
      if (!selected.has(`account:${a.id}`)) continue;
      if (!existingAcctIds.has(a.id)) {
        tx.insert(accounts)
          .values({
            ...a,
            ownerId: uid,
          })
          .run();
        existingAcctIds.add(a.id);
        added++;
      } else {
        tx.update(accounts)
          .set({
            name: a.name,
            institution: a.institution,
            interestRateBps: a.interestRateBps,
            maturityDate: a.maturityDate,
            isArchived: a.isArchived,
          })
          .where(eq(accounts.id, a.id))
          .run();
        updated++;
      }
    }

    const newlyAddedHoldingIds = new Set<string>();
    for (const h of payload.data.holdings) {
      if (!selected.has(`holding:${h.id}`)) continue;
      if (!existingHoldIds.has(h.id)) {
        tx.insert(holdings)
          .values({
            ...h,
            ownerId: uid,
          })
          .run();
        existingHoldIds.add(h.id);
        newlyAddedHoldingIds.add(h.id);
        added++;
      } else {
        tx.update(holdings)
          .set({
            name: h.name,
            symbol: h.symbol,
            platform: h.platform,
            currentValueMinor: h.currentValueMinor,
            lastPricedAt: h.lastPricedAt,
            updatedAt: h.updatedAt,
          })
          .where(eq(holdings.id, h.id))
          .run();
        updated++;
      }
    }

    for (const t of payload.data.transactions) {
      if (!selected.has(`transaction:${t.id}`)) continue;
      if (existingTxIds.has(t.id)) continue;

      const resolvedCatId = t.categoryId ? (categoryRemap[t.categoryId] ?? t.categoryId) : null;
      const validCatId = resolvedCatId && existingCatIds.has(resolvedCatId) ? resolvedCatId : null;
      const validSrcId = t.sourceAccountId && existingAcctIds.has(t.sourceAccountId) ? t.sourceAccountId : null;
      const validDstId =
        t.destinationAccountId && existingAcctIds.has(t.destinationAccountId)
          ? t.destinationAccountId
          : null;

      if (validSrcId && ["expense", "transfer", "saving"].includes(t.entryType)) {
        const src = tx.select().from(accounts).where(eq(accounts.id, validSrcId)).get();
        if (src) {
          const delta = convertAmountBetweenCurrencies(
            t.amountMinor,
            t.currency as CurrencyCode,
            src.currency as CurrencyCode,
            profile.usdInrRateMinor
          );
          tx.update(accounts)
            .set({ balanceMinor: src.balanceMinor - delta })
            .where(eq(accounts.id, src.id))
            .run();
        }
      }

      if (validDstId && ["salary_credit", "transfer", "saving"].includes(t.entryType)) {
        const dst = tx.select().from(accounts).where(eq(accounts.id, validDstId)).get();
        if (dst) {
          const delta = convertAmountBetweenCurrencies(
            t.amountMinor,
            t.currency as CurrencyCode,
            dst.currency as CurrencyCode,
            profile.usdInrRateMinor
          );
          tx.update(accounts)
            .set({ balanceMinor: dst.balanceMinor + delta })
            .where(eq(accounts.id, dst.id))
            .run();
        }
      }

      tx.insert(transactions)
        .values({
          ...t,
          ownerId: uid,
          categoryId: validCatId,
          sourceAccountId: validSrcId,
          destinationAccountId: validDstId,
        })
        .run();
      existingTxIds.add(t.id);
      added++;
    }

    for (const c of payload.data.contributions) {
      if (!selected.has(`contribution:${c.id}`)) continue;
      if (existingContribIds.has(c.id) || !existingHoldIds.has(c.holdingId)) continue;

      const validSrcId = c.sourceAccountId && existingAcctIds.has(c.sourceAccountId) ? c.sourceAccountId : null;
      const validTxId = c.transactionId && existingTxIds.has(c.transactionId) ? c.transactionId : null;

      if (!newlyAddedHoldingIds.has(c.holdingId)) {
        const h = tx.select().from(holdings).where(eq(holdings.id, c.holdingId)).get();
        if (h && h.valuationMode === "amount") {
          tx.update(holdings)
            .set({
              investedAmountMinor: h.investedAmountMinor + c.amountMinor,
              currentValueMinor:
                h.currentValueMinor !== null ? h.currentValueMinor + c.amountMinor : null,
              updatedAt: new Date().toISOString(),
            })
            .where(eq(holdings.id, h.id))
            .run();
        }
      }

      tx.insert(investmentContributions)
        .values({
          ...c,
          ownerId: uid,
          sourceAccountId: validSrcId,
          transactionId: validTxId,
        })
        .run();
      existingContribIds.add(c.id);
      added++;
    }

    for (const g of payload.data.goals) {
      if (!selected.has(`goal:${g.id}`)) continue;
      if (!existingGoalIds.has(g.id)) {
        tx.insert(goals)
          .values({
            ...g,
            ownerId: uid,
          })
          .run();
        const links = payload.data.goalLinks.filter((l) => l.goalId === g.id);
        for (const l of links) {
          tx.insert(goalLinks).values(l).run();
        }
        existingGoalIds.add(g.id);
        added++;
      } else {
        tx.update(goals)
          .set({
            name: g.name,
            targetAmountMinor: g.targetAmountMinor,
            targetDate: g.targetDate,
            category: g.category,
          })
          .where(eq(goals.id, g.id))
          .run();
        updated++;
      }
    }
  });

  return { added, updated };
}
