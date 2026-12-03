import crypto from "node:crypto";
import { and, desc, eq } from "drizzle-orm";
import type { AppDb } from "@/db/client";
import { accounts, holdings, investmentContributions, transactions } from "@/db/schema";
import { computeHoldingTotals } from "@/lib/holdings-math";
import { convertToInrMinor, fromMicroUnits, toMicroUnits, toMinorUnits, type CurrencyCode } from "@/lib/money";
import { canAccessResource } from "@/lib/security/permissions";
import { DomainError } from "./ledger.service";

function convertAmountBetweenCurrencies(
  amountMinor: number,
  fromCurr: CurrencyCode,
  toCurr: CurrencyCode,
  usdInrRateMinor: number
): number {
  if (fromCurr === toCurr) return amountMinor;
  if (fromCurr === "USD" && toCurr === "INR") {
    return convertToInrMinor(amountMinor, "USD", usdInrRateMinor);
  }
  return Math.round((amountMinor * 100) / usdInrRateMinor);
}

export function listUserHoldings(db: AppDb, uid: string, usdInrRateMinor: number) {
  const rows = db
    .select()
    .from(holdings)
    .where(eq(holdings.ownerId, uid))
    .orderBy(holdings.assetClass, holdings.name)
    .all();

  return rows.map((h) => {
    const totals = computeHoldingTotals(h, usdInrRateMinor);
    return {
      ...h,
      units: fromMicroUnits(h.unitsMicro),
      vestedUnits: fromMicroUnits(h.vestedUnitsMicro),
      unvestedUnits: fromMicroUnits(h.unvestedUnitsMicro),
      ...totals,
    };
  });
}

export function createUserHolding(
  db: AppDb,
  uid: string,
  usdInrRateMinor: number,
  input: {
    assetClass: "mutual_fund" | "indian_stock" | "us_stock" | "company_rsu";
    symbol: string;
    name: string;
    platform: string;
    currency: CurrencyCode;
    valuationMode: "amount" | "units";
    investedAmount?: number;
    currentValue?: number | null;
    units: number;
    avgBuyPrice: number;
    currentPrice: number;
    vestedUnits: number;
    unvestedUnits: number;
    linkedAccountId?: string | null;
    sourceAccountId?: string | null;
    occurredAt?: string;
    lastPricedAt?: string;
    visibility: "personal" | "shared";
  }
) {
  const nowDate = new Date().toISOString().slice(0, 10);
  const nowIso = new Date().toISOString();
  const totalUnits =
    input.assetClass === "company_rsu" ? input.vestedUnits + input.unvestedUnits : input.units;

  const investedAmountMinor =
    input.valuationMode === "amount" ? toMinorUnits(input.investedAmount ?? 0) : 0;
  const currentValueMinor =
    input.valuationMode === "amount"
      ? input.currentValue !== undefined && input.currentValue !== null
        ? toMinorUnits(input.currentValue)
        : null
      : null;

  return db.transaction((tx) => {
    if (input.linkedAccountId) {
      const acct = tx.select().from(accounts).where(eq(accounts.id, input.linkedAccountId)).get();
      if (!acct || !canAccessResource(uid, acct, "read")) {
        throw new DomainError("Linked account not found", 404);
      }
    }

    const row = {
      id: crypto.randomUUID(),
      ownerId: uid,
      visibility: input.visibility,
      assetClass: input.assetClass,
      symbol: input.symbol.trim().toUpperCase(),
      name: input.name.trim(),
      platform: input.platform.trim(),
      currency: input.currency,
      valuationMode: input.valuationMode,
      investedAmountMinor,
      currentValueMinor,
      unitsMicro: toMicroUnits(totalUnits),
      avgBuyPriceMinor: toMinorUnits(input.avgBuyPrice),
      currentPriceMinor: toMinorUnits(input.currentPrice),
      vestedUnitsMicro: toMicroUnits(input.vestedUnits),
      unvestedUnitsMicro: toMicroUnits(input.unvestedUnits),
      linkedAccountId: input.linkedAccountId ?? null,
      lastPricedAt: input.lastPricedAt ?? nowDate,
      updatedAt: nowIso,
    };

    tx.insert(holdings).values(row).run();

    if (input.sourceAccountId && investedAmountMinor > 0) {
      recordBankDeductionAndContribution(tx as unknown as AppDb, uid, usdInrRateMinor, {
        holdingId: row.id,
        holdingName: row.name,
        holdingCurrency: row.currency as CurrencyCode,
        holdingVisibility: row.visibility,
        contributionType: "lumpsum",
        amountMinor: investedAmountMinor,
        occurredAt: input.occurredAt ?? nowDate,
        sourceAccountId: input.sourceAccountId,
        note: `Initial Investment — ${row.name}`,
        nowIso,
      });
    }

    return row;
  });
}

export function updateUserHolding(
  db: AppDb,
  uid: string,
  holdingId: string,
  input: {
    name?: string;
    symbol?: string;
    investedAmount?: number;
    currentValue?: number | null;
    units?: number;
    avgBuyPrice?: number;
    currentPrice?: number;
    vestedUnits?: number;
    unvestedUnits?: number;
    platform?: string;
    lastPricedAt?: string;
  }
) {
  const existing = db.select().from(holdings).where(eq(holdings.id, holdingId)).get();
  if (!existing || !canAccessResource(uid, existing, "write")) {
    throw new DomainError("Holding not found", 404);
  }

  const updates: Partial<typeof holdings.$inferInsert> = {
    updatedAt: new Date().toISOString(),
  };

  if (input.name !== undefined) updates.name = input.name.trim();
  if (input.symbol !== undefined) updates.symbol = input.symbol.trim().toUpperCase();
  if (input.investedAmount !== undefined) updates.investedAmountMinor = toMinorUnits(input.investedAmount);
  if (input.currentValue !== undefined) {
    updates.currentValueMinor = input.currentValue === null ? null : toMinorUnits(input.currentValue);
    updates.lastPricedAt = input.lastPricedAt ?? new Date().toISOString().slice(0, 10);
  }
  if (input.units !== undefined) updates.unitsMicro = toMicroUnits(input.units);
  if (input.avgBuyPrice !== undefined) updates.avgBuyPriceMinor = toMinorUnits(input.avgBuyPrice);
  if (input.currentPrice !== undefined) updates.currentPriceMinor = toMinorUnits(input.currentPrice);
  if (input.vestedUnits !== undefined) updates.vestedUnitsMicro = toMicroUnits(input.vestedUnits);
  if (input.unvestedUnits !== undefined) updates.unvestedUnitsMicro = toMicroUnits(input.unvestedUnits);
  if (input.platform !== undefined) updates.platform = input.platform.trim();
  if (input.lastPricedAt !== undefined) updates.lastPricedAt = input.lastPricedAt;

  if (existing.assetClass === "company_rsu" && (input.vestedUnits !== undefined || input.unvestedUnits !== undefined)) {
    const vested = input.vestedUnits ?? fromMicroUnits(existing.vestedUnitsMicro);
    const unvested = input.unvestedUnits ?? fromMicroUnits(existing.unvestedUnitsMicro);
    updates.unitsMicro = toMicroUnits(vested + unvested);
  }

  db.update(holdings).set(updates).where(eq(holdings.id, holdingId)).run();
  return db.select().from(holdings).where(eq(holdings.id, holdingId)).get();
}

function revertContributionTransaction(
  tx: AppDb,
  usdInrRateMinor: number,
  transactionId: string | null
) {
  if (!transactionId) return;
  const linkedTx = tx
    .select()
    .from(transactions)
    .where(eq(transactions.id, transactionId))
    .get();
  if (linkedTx && linkedTx.sourceAccountId) {
    const src = tx.select().from(accounts).where(eq(accounts.id, linkedTx.sourceAccountId)).get();
    if (src) {
      const restoreDelta = convertAmountBetweenCurrencies(
        linkedTx.amountMinor,
        linkedTx.currency as CurrencyCode,
        src.currency as CurrencyCode,
        usdInrRateMinor
      );
      tx.update(accounts)
        .set({ balanceMinor: src.balanceMinor + restoreDelta })
        .where(eq(accounts.id, src.id))
        .run();
    }
  }
  tx.delete(transactions).where(eq(transactions.id, transactionId)).run();
}

export function deleteUserHolding(
  db: AppDb,
  uid: string,
  usdInrRateMinor: number,
  holdingId: string
) {
  return db.transaction((tx) => {
    const existing = tx.select().from(holdings).where(eq(holdings.id, holdingId)).get();
    if (!existing || !canAccessResource(uid, existing, "write")) {
      throw new DomainError("Holding not found", 404);
    }

    const contribs = tx
      .select({ transactionId: investmentContributions.transactionId })
      .from(investmentContributions)
      .where(eq(investmentContributions.holdingId, holdingId))
      .all();

    for (const c of contribs) {
      revertContributionTransaction(tx as unknown as AppDb, usdInrRateMinor, c.transactionId);
    }

    tx.delete(holdings).where(eq(holdings.id, holdingId)).run();
    return { deleted: true };
  });
}

export function listHoldingContributions(db: AppDb, uid: string, holdingId: string) {
  const holding = db.select().from(holdings).where(eq(holdings.id, holdingId)).get();
  if (!holding || !canAccessResource(uid, holding, "read")) {
    throw new DomainError("Holding not found", 404);
  }
  return db
    .select()
    .from(investmentContributions)
    .where(and(eq(investmentContributions.ownerId, uid), eq(investmentContributions.holdingId, holdingId)))
    .orderBy(desc(investmentContributions.occurredAt), desc(investmentContributions.createdAt))
    .all();
}

function recordBankDeductionAndContribution(
  tx: AppDb,
  uid: string,
  usdInrRateMinor: number,
  params: {
    holdingId: string;
    holdingName: string;
    holdingCurrency: CurrencyCode;
    holdingVisibility: string;
    contributionType: "sip" | "lumpsum";
    amountMinor: number;
    occurredAt: string;
    sourceAccountId?: string | null;
    note: string;
    nowIso: string;
  }
) {
  let transactionId: string | null = null;

  if (params.sourceAccountId) {
    const sourceAcct = tx.select().from(accounts).where(eq(accounts.id, params.sourceAccountId)).get();
    if (!sourceAcct || !canAccessResource(uid, sourceAcct, "write")) {
      throw new DomainError("Source bank account not found", 404);
    }

    const debitDelta = convertAmountBetweenCurrencies(
      params.amountMinor,
      params.holdingCurrency,
      sourceAcct.currency as CurrencyCode,
      usdInrRateMinor
    );
    tx.update(accounts)
      .set({ balanceMinor: sourceAcct.balanceMinor - debitDelta })
      .where(eq(accounts.id, sourceAcct.id))
      .run();

    transactionId = crypto.randomUUID();
    tx.insert(transactions)
      .values({
        id: transactionId,
        ownerId: uid,
        visibility: params.holdingVisibility,
        entryType: "saving",
        amountMinor: params.amountMinor,
        currency: params.holdingCurrency,
        occurredAt: params.occurredAt,
        sourceAccountId: sourceAcct.id,
        destinationAccountId: null,
        categoryId: null,
        note: params.note || `${params.contributionType.toUpperCase()} — ${params.holdingName}`,
        createdAt: params.nowIso,
      })
      .run();
  }

  const contrib = {
    id: crypto.randomUUID(),
    ownerId: uid,
    holdingId: params.holdingId,
    contributionType: params.contributionType,
    amountMinor: params.amountMinor,
    currency: params.holdingCurrency,
    occurredAt: params.occurredAt,
    sourceAccountId: params.sourceAccountId ?? null,
    transactionId,
    note: params.note,
    createdAt: params.nowIso,
  };
  tx.insert(investmentContributions).values(contrib).run();
  return contrib;
}

export function addHoldingContribution(
  db: AppDb,
  uid: string,
  usdInrRateMinor: number,
  holdingId: string,
  input: {
    contributionType: "sip" | "lumpsum";
    amount: number;
    occurredAt: string;
    sourceAccountId?: string | null;
    note: string;
  }
) {
  const amountMinor = toMinorUnits(input.amount);

  return db.transaction((tx) => {
    const holding = tx.select().from(holdings).where(eq(holdings.id, holdingId)).get();
    if (!holding || !canAccessResource(uid, holding, "write")) {
      throw new DomainError("Holding not found", 404);
    }

    const now = new Date().toISOString();
    const contrib = recordBankDeductionAndContribution(tx as unknown as AppDb, uid, usdInrRateMinor, {
      holdingId: holding.id,
      holdingName: holding.name,
      holdingCurrency: holding.currency as CurrencyCode,
      holdingVisibility: holding.visibility,
      contributionType: input.contributionType,
      amountMinor,
      occurredAt: input.occurredAt,
      sourceAccountId: input.sourceAccountId,
      note: input.note,
      nowIso: now,
    });

    if (holding.valuationMode === "amount") {
      const nextInvested = holding.investedAmountMinor + amountMinor;
      const nextCurrent =
        holding.currentValueMinor !== null ? holding.currentValueMinor + amountMinor : null;
      tx.update(holdings)
        .set({
          investedAmountMinor: nextInvested,
          currentValueMinor: nextCurrent,
          updatedAt: now,
        })
        .where(eq(holdings.id, holding.id))
        .run();
    } else if (holding.currentPriceMinor > 0) {
      const addedUnitsMicro = toMicroUnits(amountMinor / holding.currentPriceMinor);
      tx.update(holdings)
        .set({
          unitsMicro: holding.unitsMicro + addedUnitsMicro,
          updatedAt: now,
        })
        .where(eq(holdings.id, holding.id))
        .run();
    }

    return contrib;
  });
}

export function deleteHoldingContribution(
  db: AppDb,
  uid: string,
  usdInrRateMinor: number,
  contributionId: string
) {
  return db.transaction((tx) => {
    const contrib = tx
      .select()
      .from(investmentContributions)
      .where(eq(investmentContributions.id, contributionId))
      .get();
    if (!contrib || !canAccessResource(uid, contrib, "write")) {
      throw new DomainError("Installment not found", 404);
    }

    const holding = tx.select().from(holdings).where(eq(holdings.id, contrib.holdingId)).get();
    if (holding && holding.valuationMode === "amount") {
      const nextInvested = Math.max(0, holding.investedAmountMinor - contrib.amountMinor);
      const nextCurrent =
        holding.currentValueMinor !== null
          ? Math.max(0, holding.currentValueMinor - contrib.amountMinor)
          : null;
      tx.update(holdings)
        .set({
          investedAmountMinor: nextInvested,
          currentValueMinor: nextCurrent,
          updatedAt: new Date().toISOString(),
        })
        .where(eq(holdings.id, holding.id))
        .run();
    }

    revertContributionTransaction(tx as unknown as AppDb, usdInrRateMinor, contrib.transactionId);

    tx.delete(investmentContributions).where(eq(investmentContributions.id, contributionId)).run();
    return { deleted: true };
  });
}
