import crypto from "node:crypto";
import { eq } from "drizzle-orm";
import type { AppDb } from "@/db/client";
import { accounts, goalLinks, goals, holdings } from "@/db/schema";
import { computeHoldingTotals } from "@/lib/holdings-math";
import { convertToInrMinor, toMinorUnits, type CurrencyCode } from "@/lib/money";
import { canAccessResource } from "@/lib/security/permissions";
import { DomainError } from "./ledger.service";

export type GoalLinkInput = {
  targetType: "account" | "holding";
  accountId?: string | null;
  holdingId?: string | null;
  allocationPct: number;
};

function computeMonthsRemaining(targetDate: string): number {
  const now = new Date();
  const target = new Date(`${targetDate}T00:00:00Z`);
  const diffMonths =
    (target.getUTCFullYear() - now.getUTCFullYear()) * 12 +
    (target.getUTCMonth() - now.getUTCMonth());
  return Math.max(1, diffMonths);
}

export function listGoalsWithProgress(db: AppDb, uid: string, usdInrRateMinor: number) {
  const userGoals = db.select().from(goals).where(eq(goals.ownerId, uid)).all();
  const userAccounts = db.select().from(accounts).where(eq(accounts.ownerId, uid)).all();
  const userHoldings = db.select().from(holdings).where(eq(holdings.ownerId, uid)).all();

  const acctMap = new Map(userAccounts.map((a) => [a.id, a]));
  const holdMap = new Map(userHoldings.map((h) => [h.id, h]));

  return userGoals.map((goal) => {
    const links = db.select().from(goalLinks).where(eq(goalLinks.goalId, goal.id)).all();
    let currentInrMinor = 0;

    const resolvedLinks = links.map((link) => {
      if (link.targetType === "account" && link.accountId) {
        const acct = acctMap.get(link.accountId);
        if (!acct) return { ...link, name: "Missing account", allocatedInrMinor: 0 };
        const inrMinor = convertToInrMinor(acct.balanceMinor, acct.currency as CurrencyCode, usdInrRateMinor);
        const allocatedInrMinor = Math.round((inrMinor * link.allocationPct) / 100);
        currentInrMinor += allocatedInrMinor;
        return { ...link, name: acct.name, allocatedInrMinor };
      }
      if (link.targetType === "holding" && link.holdingId) {
        const hold = holdMap.get(link.holdingId);
        if (!hold) return { ...link, name: "Missing holding", allocatedInrMinor: 0 };
        const totals = computeHoldingTotals(hold, usdInrRateMinor);
        const allocatedInrMinor = Math.round((totals.effectiveInrMinor * link.allocationPct) / 100);
        currentInrMinor += allocatedInrMinor;
        const label = hold.symbol ? `${hold.symbol} (${hold.name})` : hold.name;
        return { ...link, name: label, allocatedInrMinor };
      }
      return { ...link, name: "Unknown", allocatedInrMinor: 0 };
    });

    const targetInrMinor = convertToInrMinor(
      goal.targetAmountMinor,
      goal.currency as CurrencyCode,
      usdInrRateMinor
    );
    const shortfallInrMinor = Math.max(0, targetInrMinor - currentInrMinor);
    const monthsRemaining = computeMonthsRemaining(goal.targetDate);
    const monthlyRequiredInrMinor =
      shortfallInrMinor > 0 ? Math.ceil(shortfallInrMinor / monthsRemaining) : 0;
    const progressPct =
      targetInrMinor > 0 ? Math.min(100, Math.round((currentInrMinor / targetInrMinor) * 1000) / 10) : 0;

    return {
      ...goal,
      targetInrMinor,
      currentInrMinor,
      shortfallInrMinor,
      monthlyRequiredInrMinor,
      progressPct,
      links: resolvedLinks,
    };
  });
}

function validateGoalLinks(
  db: AppDb,
  uid: string,
  links: GoalLinkInput[],
  excludeGoalId?: string
): void {
  const userGoals = db.select().from(goals).where(eq(goals.ownerId, uid)).all();
  const acctTotals = new Map<string, number>();
  const holdTotals = new Map<string, number>();

  for (const g of userGoals) {
    if (excludeGoalId && g.id === excludeGoalId) continue;
    const gLinks = db.select().from(goalLinks).where(eq(goalLinks.goalId, g.id)).all();
    for (const l of gLinks) {
      if (l.targetType === "account" && l.accountId) {
        acctTotals.set(l.accountId, (acctTotals.get(l.accountId) ?? 0) + l.allocationPct);
      }
      if (l.targetType === "holding" && l.holdingId) {
        holdTotals.set(l.holdingId, (holdTotals.get(l.holdingId) ?? 0) + l.allocationPct);
      }
    }
  }

  for (const link of links) {
    if (link.targetType === "account" && link.accountId) {
      const acct = db.select().from(accounts).where(eq(accounts.id, link.accountId)).get();
      if (!acct || !canAccessResource(uid, acct, "read")) {
        throw new DomainError("Linked account not found", 404);
      }
      const next = (acctTotals.get(link.accountId) ?? 0) + link.allocationPct;
      if (next > 100) {
        throw new DomainError(`Allocation for ${acct.name} exceeds 100% across goals`, 400);
      }
      acctTotals.set(link.accountId, next);
    }
    if (link.targetType === "holding" && link.holdingId) {
      const hold = db.select().from(holdings).where(eq(holdings.id, link.holdingId)).get();
      if (!hold || !canAccessResource(uid, hold, "read")) {
        throw new DomainError("Linked holding not found", 404);
      }
      const next = (holdTotals.get(link.holdingId) ?? 0) + link.allocationPct;
      if (next > 100) {
        throw new DomainError(`Allocation for ${hold.symbol} exceeds 100% across goals`, 400);
      }
      holdTotals.set(link.holdingId, next);
    }
  }
}

export function createUserGoal(
  db: AppDb,
  uid: string,
  input: {
    name: string;
    targetAmount: number;
    currency: CurrencyCode;
    targetDate: string;
    category: string;
    links: GoalLinkInput[];
    visibility: "personal" | "shared";
  }
) {
  return db.transaction((tx) => {
    validateGoalLinks(tx as unknown as AppDb, uid, input.links);
    const goalId = crypto.randomUUID();
    tx.insert(goals)
      .values({
        id: goalId,
        ownerId: uid,
        visibility: input.visibility,
        name: input.name,
        targetAmountMinor: toMinorUnits(input.targetAmount),
        currency: input.currency,
        targetDate: input.targetDate,
        category: input.category,
        createdAt: new Date().toISOString(),
      })
      .run();

    for (const link of input.links) {
      tx.insert(goalLinks)
        .values({
          id: crypto.randomUUID(),
          goalId,
          targetType: link.targetType,
          accountId: link.targetType === "account" ? (link.accountId ?? null) : null,
          holdingId: link.targetType === "holding" ? (link.holdingId ?? null) : null,
          allocationPct: link.allocationPct,
        })
        .run();
    }
    return goalId;
  });
}

export function updateUserGoal(
  db: AppDb,
  uid: string,
  goalId: string,
  input: {
    name?: string;
    targetAmount?: number;
    targetDate?: string;
    category?: string;
    links?: GoalLinkInput[];
  }
) {
  return db.transaction((tx) => {
    const existing = tx.select().from(goals).where(eq(goals.id, goalId)).get();
    if (!existing || !canAccessResource(uid, existing, "write")) {
      throw new DomainError("Goal not found", 404);
    }
    const updates: Partial<typeof goals.$inferInsert> = {};
    if (input.name !== undefined) updates.name = input.name;
    if (input.targetAmount !== undefined) updates.targetAmountMinor = toMinorUnits(input.targetAmount);
    if (input.targetDate !== undefined) updates.targetDate = input.targetDate;
    if (input.category !== undefined) updates.category = input.category;

    if (Object.keys(updates).length > 0) {
      tx.update(goals).set(updates).where(eq(goals.id, goalId)).run();
    }

    if (input.links !== undefined) {
      validateGoalLinks(tx as unknown as AppDb, uid, input.links, goalId);
      tx.delete(goalLinks).where(eq(goalLinks.goalId, goalId)).run();
      for (const link of input.links) {
        tx.insert(goalLinks)
          .values({
            id: crypto.randomUUID(),
            goalId,
            targetType: link.targetType,
            accountId: link.targetType === "account" ? (link.accountId ?? null) : null,
            holdingId: link.targetType === "holding" ? (link.holdingId ?? null) : null,
            allocationPct: link.allocationPct,
          })
          .run();
      }
    }
    return { updated: true };
  });
}

export function deleteUserGoal(db: AppDb, uid: string, goalId: string) {
  const existing = db.select().from(goals).where(eq(goals.id, goalId)).get();
  if (!existing || !canAccessResource(uid, existing, "write")) {
    throw new DomainError("Goal not found", 404);
  }
  db.delete(goals).where(eq(goals.id, goalId)).run();
  return { deleted: true };
}
