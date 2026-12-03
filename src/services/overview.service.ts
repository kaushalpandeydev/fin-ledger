import { and, desc, eq, gte } from "drizzle-orm";
import type { AppDb } from "@/db/client";
import { accounts, categories, holdings, transactions, users } from "@/db/schema";
import { computeHoldingTotals } from "@/lib/holdings-math";
import { convertToInrMinor, type CurrencyCode } from "@/lib/money";
import { listGoalsWithProgress } from "./goals.service";

export function getDashboardOverview(db: AppDb, uid: string, targetMonth?: string) {
  const user = db.select().from(users).where(eq(users.id, uid)).get();
  const usdInrRateMinor = user?.usdInrRateMinor ?? 8400;

  const now = new Date();
  const currentMonth =
    targetMonth && /^\d{4}-\d{2}$/.test(targetMonth)
      ? targetMonth
      : `${now.getUTCFullYear()}-${String(now.getUTCMonth() + 1).padStart(2, "0")}`;

  const userAccounts = db
    .select()
    .from(accounts)
    .where(and(eq(accounts.ownerId, uid), eq(accounts.isArchived, 0)))
    .all();

  const userHoldings = db.select().from(holdings).where(eq(holdings.ownerId, uid)).all();
  const userCategories = db.select().from(categories).where(eq(categories.ownerId, uid)).all();
  const catMap = new Map(userCategories.map((c) => [c.id, c.name]));
  const acctMap = new Map(userAccounts.map((a) => [a.id, a.name]));

  let bankCashMinor = 0;
  let fixedSavingsMinor = 0;
  let liabilitiesMinor = 0;

  for (const a of userAccounts) {
    const inr = convertToInrMinor(a.balanceMinor, a.currency as CurrencyCode, usdInrRateMinor);
    if (a.category === "credit_card" || inr < 0) {
      liabilitiesMinor += Math.abs(inr);
    } else if (["fixed_deposit", "recurring_deposit", "debt_mf", "ppf_epf"].includes(a.category)) {
      fixedSavingsMinor += inr;
    } else {
      bankCashMinor += inr;
    }
  }

  let indianInvMinor = 0;
  let usInvMinor = 0;
  for (const h of userHoldings) {
    const totals = computeHoldingTotals(h, usdInrRateMinor);
    if (h.assetClass === "us_stock" || h.assetClass === "company_rsu") {
      usInvMinor += totals.effectiveInrMinor;
    } else {
      indianInvMinor += totals.effectiveInrMinor;
    }
  }

  const netWorthMinor = bankCashMinor + fixedSavingsMinor + indianInvMinor + usInvMinor - liabilitiesMinor;

  const startSixMonthsAgo = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - 5, 1));
  const sixMonthStart = startSixMonthsAgo.toISOString().slice(0, 10);

  const recentPeriodTx = db
    .select()
    .from(transactions)
    .where(and(eq(transactions.ownerId, uid), gte(transactions.occurredAt, sixMonthStart)))
    .orderBy(desc(transactions.occurredAt), desc(transactions.createdAt))
    .all();

  const monthlyMap = new Map<string, { month: string; incomeMinor: number; expenseMinor: number; savedMinor: number }>();
  for (let i = 5; i >= 0; i--) {
    const d = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - i, 1));
    const key = `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, "0")}`;
    monthlyMap.set(key, { month: key, incomeMinor: 0, expenseMinor: 0, savedMinor: 0 });
  }

  for (const t of recentPeriodTx) {
    const ym = t.occurredAt.slice(0, 7);
    const bucket = monthlyMap.get(ym);
    if (!bucket) continue;
    const inr = convertToInrMinor(t.amountMinor, t.currency as CurrencyCode, usdInrRateMinor);
    if (t.entryType === "salary_credit") bucket.incomeMinor += inr;
    if (t.entryType === "expense") bucket.expenseMinor += inr;
    if (t.entryType === "expense_refund") bucket.expenseMinor -= inr;
    if (t.entryType === "saving") bucket.savedMinor += inr;
  }

  const monthStats = monthlyMap.get(currentMonth) ?? {
    month: currentMonth,
    incomeMinor: 0,
    expenseMinor: 0,
    savedMinor: 0,
  };

  const recentTransactions = db
    .select()
    .from(transactions)
    .where(eq(transactions.ownerId, uid))
    .orderBy(desc(transactions.occurredAt), desc(transactions.createdAt))
    .limit(6)
    .all()
    .map((t) => ({
      id: t.id,
      entryType: t.entryType,
      amountMinor: t.amountMinor,
      currency: t.currency,
      occurredAt: t.occurredAt,
      note: t.note,
      categoryName: (t.categoryId && catMap.get(t.categoryId)) || null,
      sourceAccountName: (t.sourceAccountId && acctMap.get(t.sourceAccountId)) || null,
      destinationAccountName: (t.destinationAccountId && acctMap.get(t.destinationAccountId)) || null,
    }));

  const goals = listGoalsWithProgress(db, uid, usdInrRateMinor);

  return {
    currentMonth,
    usdInrRateMinor,
    netWorthMinor,
    monthlyIncomeMinor: monthStats.incomeMinor,
    monthlyExpenseMinor: monthStats.expenseMinor,
    monthlySavedMinor: monthStats.savedMinor,
    savingsRatePct:
      monthStats.incomeMinor > 0
        ? Math.round((monthStats.savedMinor / monthStats.incomeMinor) * 1000) / 10
        : 0,
    wealthBreakdown: {
      indianInvestmentsMinor: indianInvMinor,
      usAndRsuMinor: usInvMinor,
      fixedSavingsMinor,
      bankCashMinor,
      liabilitiesMinor,
    },
    cashflowSeries: Array.from(monthlyMap.values()),
    recentTransactions,
    goals,
  };
}
