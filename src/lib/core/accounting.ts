import { PDFDocument, StandardFonts, rgb } from "pdf-lib";
import { computeHoldingTotals } from "@/lib/holdings-math";
import { convertToInrMinor, fromMicroUnits, fromMinorUnits, type CurrencyCode } from "@/lib/money";

export type VaultAccount = {
  id: string;
  ownerId: string;
  visibility: string;
  name: string;
  category: string;
  institution: string;
  currency: string;
  balanceMinor: number;
  interestRateBps: number;
  maturityDate: string | null;
  isArchived: number;
  createdAt: string;
  updatedAt?: string;
};

export type VaultCategory = {
  id: string;
  ownerId: string;
  name: string;
  kind: string;
  monthlyBudgetMinor: number;
  updatedAt?: string;
};

export type VaultTransaction = {
  id: string;
  ownerId: string;
  visibility: string;
  entryType: string;
  amountMinor: number;
  currency: string;
  occurredAt: string;
  sourceAccountId: string | null;
  destinationAccountId: string | null;
  categoryId: string | null;
  note: string;
  createdAt: string;
  updatedAt?: string;
};

export type VaultHolding = {
  id: string;
  ownerId: string;
  visibility: string;
  assetClass: string;
  symbol: string;
  name: string;
  platform: string;
  currency: string;
  valuationMode: string;
  investedAmountMinor: number;
  currentValueMinor: number | null;
  unitsMicro: number;
  avgBuyPriceMinor: number;
  currentPriceMinor: number;
  vestedUnitsMicro: number;
  unvestedUnitsMicro: number;
  linkedAccountId: string | null;
  lastPricedAt: string;
  updatedAt: string;
};

export type VaultContribution = {
  id: string;
  ownerId: string;
  holdingId: string;
  contributionType: string;
  amountMinor: number;
  currency: string;
  occurredAt: string;
  sourceAccountId: string | null;
  transactionId: string | null;
  note: string;
  createdAt: string;
};

export type VaultGoal = {
  id: string;
  ownerId: string;
  visibility: string;
  name: string;
  targetAmountMinor: number;
  currency: string;
  targetDate: string;
  category: string;
  createdAt: string;
  updatedAt?: string;
};

export type VaultGoalLink = {
  id: string;
  goalId: string;
  targetType: string;
  accountId: string | null;
  holdingId: string | null;
  allocationPct: number;
};

export type VaultStoreSnapshot = {
  accounts: VaultAccount[];
  categories: VaultCategory[];
  transactions: VaultTransaction[];
  holdings: VaultHolding[];
  contributions: VaultContribution[];
  goals: VaultGoal[];
  goalLinks: VaultGoalLink[];
};

export function convertAmountBetweenCurrencies(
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

export function computeMonthsRemaining(targetDate: string): number {
  const now = new Date();
  const target = new Date(`${targetDate}T00:00:00Z`);
  const diffMonths =
    (target.getUTCFullYear() - now.getUTCFullYear()) * 12 +
    (target.getUTCMonth() - now.getUTCMonth());
  return Math.max(1, diffMonths);
}

export function computeGoalsProgress(
  goalsList: VaultGoal[],
  linksList: VaultGoalLink[],
  accountsList: VaultAccount[],
  holdingsList: VaultHolding[],
  usdInrRateMinor: number
) {
  const acctMap = new Map(accountsList.map((a) => [a.id, a]));
  const holdMap = new Map(holdingsList.map((h) => [h.id, h]));

  return goalsList.map((goal) => {
    const links = linksList.filter((l) => l.goalId === goal.id);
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

export function computeOverviewMetrics(
  store: VaultStoreSnapshot,
  usdInrRateMinor: number,
  targetMonth?: string
) {
  const now = new Date();
  const currentMonth =
    targetMonth && /^\d{4}-\d{2}$/.test(targetMonth)
      ? targetMonth
      : `${now.getUTCFullYear()}-${String(now.getUTCMonth() + 1).padStart(2, "0")}`;

  const activeAccounts = store.accounts.filter((a) => a.isArchived === 0);
  const catMap = new Map(store.categories.map((c) => [c.id, c.name]));
  const acctMap = new Map(activeAccounts.map((a) => [a.id, a.name]));

  let bankCashMinor = 0;
  let fixedSavingsMinor = 0;
  let liabilitiesMinor = 0;

  for (const a of activeAccounts) {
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
  for (const h of store.holdings) {
    const totals = computeHoldingTotals(h, usdInrRateMinor);
    if (h.assetClass === "us_stock" || h.assetClass === "company_rsu") {
      usInvMinor += totals.effectiveInrMinor;
    } else {
      indianInvMinor += totals.effectiveInrMinor;
    }
  }

  const netWorthMinor = bankCashMinor + fixedSavingsMinor + indianInvMinor + usInvMinor - liabilitiesMinor;

  const monthlyMap = new Map<string, { month: string; incomeMinor: number; expenseMinor: number; savedMinor: number }>();
  for (let i = 5; i >= 0; i--) {
    const d = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - i, 1));
    const key = `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, "0")}`;
    monthlyMap.set(key, { month: key, incomeMinor: 0, expenseMinor: 0, savedMinor: 0 });
  }

  for (const t of store.transactions) {
    const ym = t.occurredAt.slice(0, 7);
    const bucket = monthlyMap.get(ym);
    if (!bucket) continue;
    const inr = convertToInrMinor(t.amountMinor, t.currency as CurrencyCode, usdInrRateMinor);
    if (t.entryType === "salary_credit") bucket.incomeMinor += inr;
    if (t.entryType === "expense") bucket.expenseMinor += inr;
    if (t.entryType === "saving") bucket.savedMinor += inr;
  }

  const monthStats = monthlyMap.get(currentMonth) ?? {
    month: currentMonth,
    incomeMinor: 0,
    expenseMinor: 0,
    savedMinor: 0,
  };

  const sortedTx = [...store.transactions].sort((a, b) =>
    b.occurredAt !== a.occurredAt
      ? b.occurredAt.localeCompare(a.occurredAt)
      : b.createdAt.localeCompare(a.createdAt)
  );

  const recentTransactions = sortedTx.slice(0, 6).map((t) => ({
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

  const goals = computeGoalsProgress(
    store.goals,
    store.goalLinks,
    activeAccounts,
    store.holdings,
    usdInrRateMinor
  );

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

export type FinancialReportSnapshot = {
  schemaVersion: "1.0";
  generatedAt: string;
  period: { fromDate: string; toDate: string };
  fxRateUsdToInr: number;
  cashflowSummary: {
    totalIncomeInr: number;
    totalExpensesInr: number;
    totalSavedInr: number;
    totalTransfersInr: number;
    savingsRatePct: number;
  };
  expensesByCategory: Array<{ category: string; amountInr: number; budgetInr: number }>;
  accountsAndSavings: Array<{
    name: string;
    category: string;
    institution: string;
    currency: string;
    balanceNative: number;
    balanceInr: number;
    interestRatePct: number;
    maturityDate: string | null;
  }>;
  investments: Array<{
    assetClass: string;
    symbol: string;
    name: string;
    platform: string;
    currency: string;
    units: number;
    vestedUnits: number;
    unvestedUnits: number;
    avgBuyPriceNative: number;
    currentPriceNative: number;
    investedAmountInr: number;
    currentValueInr: number;
    unrealizedPnlInr: number | null;
    lastPricedAt: string;
  }>;
  goals: Array<{
    name: string;
    category: string;
    targetDate: string;
    targetAmountInr: number;
    currentAmountInr: number;
    progressPct: number;
    monthlyRequiredInr: number;
    linkedSources: Array<{ name: string; allocationPct: number; allocatedInr: number }>;
  }>;
  transactions: Array<{
    occurredAt: string;
    entryType: string;
    category: string;
    amountNative: number;
    currency: string;
    amountInr: number;
    sourceAccount: string;
    destinationAccount: string;
    note: string;
  }>;
};

export function buildSnapshotFromRecords(
  store: VaultStoreSnapshot,
  usdInrRateMinor: number,
  fromDate: string,
  toDate: string
): FinancialReportSnapshot {
  const activeAccounts = store.accounts.filter((a) => a.isArchived === 0);
  const acctMap = new Map(activeAccounts.map((a) => [a.id, a.name]));
  const catMap = new Map(store.categories.map((c) => [c.id, c]));

  const periodTx = store.transactions
    .filter((t) => t.occurredAt >= fromDate && t.occurredAt <= toDate)
    .sort((a, b) => b.occurredAt.localeCompare(a.occurredAt));

  let totalIncomeMinor = 0;
  let totalExpensesMinor = 0;
  let totalSavedMinor = 0;
  let totalTransfersMinor = 0;
  const catSpendMap = new Map<string, number>();

  const mappedTx = periodTx.map((t) => {
    const inrMinor = convertToInrMinor(t.amountMinor, t.currency as CurrencyCode, usdInrRateMinor);
    if (t.entryType === "salary_credit") totalIncomeMinor += inrMinor;
    if (t.entryType === "expense") {
      totalExpensesMinor += inrMinor;
      const catName = (t.categoryId && catMap.get(t.categoryId)?.name) || "Uncategorized";
      catSpendMap.set(catName, (catSpendMap.get(catName) ?? 0) + inrMinor);
    }
    if (t.entryType === "saving") totalSavedMinor += inrMinor;
    if (t.entryType === "transfer") totalTransfersMinor += inrMinor;

    return {
      occurredAt: t.occurredAt,
      entryType: t.entryType,
      category: (t.categoryId && catMap.get(t.categoryId)?.name) || "-",
      amountNative: fromMinorUnits(t.amountMinor),
      currency: t.currency,
      amountInr: fromMinorUnits(inrMinor),
      sourceAccount: (t.sourceAccountId && acctMap.get(t.sourceAccountId)) || "-",
      destinationAccount: (t.destinationAccountId && acctMap.get(t.destinationAccountId)) || "-",
      note: t.note,
    };
  });

  const expensesByCategory = Array.from(catSpendMap.entries()).map(([category, amountMinor]) => {
    const catObj = store.categories.find((c) => c.name === category);
    return {
      category,
      amountInr: fromMinorUnits(amountMinor),
      budgetInr: fromMinorUnits(catObj?.monthlyBudgetMinor ?? 0),
    };
  });

  const mappedHoldings = store.holdings.map((h) => {
    const totals = computeHoldingTotals(h, usdInrRateMinor);
    return {
      assetClass: h.assetClass,
      symbol: h.symbol,
      name: h.name,
      platform: h.platform,
      currency: h.currency,
      units: fromMicroUnits(h.unitsMicro),
      vestedUnits: fromMicroUnits(h.vestedUnitsMicro),
      unvestedUnits: fromMicroUnits(h.unvestedUnitsMicro),
      avgBuyPriceNative: fromMinorUnits(h.avgBuyPriceMinor),
      currentPriceNative: fromMinorUnits(h.currentPriceMinor),
      investedAmountInr: fromMinorUnits(totals.costInrMinor),
      currentValueInr: fromMinorUnits(totals.effectiveInrMinor),
      unrealizedPnlInr: totals.pnlInrMinor !== null ? fromMinorUnits(totals.pnlInrMinor) : null,
      lastPricedAt: h.lastPricedAt,
    };
  });

  const goalsProgress = computeGoalsProgress(
    store.goals,
    store.goalLinks,
    activeAccounts,
    store.holdings,
    usdInrRateMinor
  ).map((g) => ({
    name: g.name,
    category: g.category,
    targetDate: g.targetDate,
    targetAmountInr: fromMinorUnits(g.targetInrMinor),
    currentAmountInr: fromMinorUnits(g.currentInrMinor),
    progressPct: g.progressPct,
    monthlyRequiredInr: fromMinorUnits(g.monthlyRequiredInrMinor),
    linkedSources: g.links.map((l) => ({
      name: l.name,
      allocationPct: l.allocationPct,
      allocatedInr: fromMinorUnits(l.allocatedInrMinor),
    })),
  }));

  const savingsRatePct =
    totalIncomeMinor > 0 ? Math.round((totalSavedMinor / totalIncomeMinor) * 1000) / 10 : 0;

  return {
    schemaVersion: "1.0",
    generatedAt: new Date().toISOString(),
    period: { fromDate, toDate },
    fxRateUsdToInr: fromMinorUnits(usdInrRateMinor),
    cashflowSummary: {
      totalIncomeInr: fromMinorUnits(totalIncomeMinor),
      totalExpensesInr: fromMinorUnits(totalExpensesMinor),
      totalSavedInr: fromMinorUnits(totalSavedMinor),
      totalTransfersInr: fromMinorUnits(totalTransfersMinor),
      savingsRatePct,
    },
    expensesByCategory,
    accountsAndSavings: activeAccounts.map((a) => ({
      name: a.name,
      category: a.category,
      institution: a.institution,
      currency: a.currency,
      balanceNative: fromMinorUnits(a.balanceMinor),
      balanceInr: fromMinorUnits(convertToInrMinor(a.balanceMinor, a.currency as CurrencyCode, usdInrRateMinor)),
      interestRatePct: a.interestRateBps / 100,
      maturityDate: a.maturityDate,
    })),
    investments: mappedHoldings,
    goals: goalsProgress,
    transactions: mappedTx,
  };
}

function escapeCsvCell(value: unknown): string {
  const str = String(value ?? "");
  const safe = /^[=+\-@]/.test(str) ? `'${str}` : str;
  if (/[",\n\r]/.test(safe)) {
    return `"${safe.replace(/"/g, '""')}"`;
  }
  return safe;
}

export function snapshotToCsvText(snapshot: FinancialReportSnapshot): string {
  const lines: string[] = [];
  lines.push(`# FinLedger Snapshot v${snapshot.schemaVersion}`);
  lines.push(`Period,${escapeCsvCell(snapshot.period.fromDate)},${escapeCsvCell(snapshot.period.toDate)}`);
  lines.push(`Total Income INR,${snapshot.cashflowSummary.totalIncomeInr}`);
  lines.push(`Total Expenses INR,${snapshot.cashflowSummary.totalExpensesInr}`);
  lines.push(`Total Saved INR,${snapshot.cashflowSummary.totalSavedInr}`);
  lines.push(`Savings Rate Pct,${snapshot.cashflowSummary.savingsRatePct}`);
  lines.push("");

  lines.push("SECTION,EXPENSES_BY_CATEGORY");
  lines.push("Category,Amount INR,Monthly Budget INR");
  for (const c of snapshot.expensesByCategory) {
    lines.push([c.category, c.amountInr, c.budgetInr].map(escapeCsvCell).join(","));
  }
  lines.push("");

  lines.push("SECTION,ACCOUNTS_AND_SAVINGS");
  lines.push("Name,Category,Institution,Currency,Balance Native,Balance INR,Interest Pct,Maturity Date");
  for (const a of snapshot.accountsAndSavings) {
    lines.push(
      [a.name, a.category, a.institution, a.currency, a.balanceNative, a.balanceInr, a.interestRatePct, a.maturityDate ?? ""]
        .map(escapeCsvCell)
        .join(",")
    );
  }
  lines.push("");

  lines.push("SECTION,INVESTMENTS");
  lines.push("Asset Class,Symbol,Name,Platform,Currency,Invested INR,Current Value INR,Unrealized PnL INR");
  for (const h of snapshot.investments) {
    lines.push(
      [
        h.assetClass,
        h.symbol,
        h.name,
        h.platform,
        h.currency,
        h.investedAmountInr,
        h.currentValueInr,
        h.unrealizedPnlInr ?? "",
      ]
        .map(escapeCsvCell)
        .join(",")
    );
  }
  lines.push("");

  lines.push("SECTION,GOALS");
  lines.push("Goal Name,Category,Target Date,Target INR,Current INR,Progress Pct,Monthly Required INR");
  for (const g of snapshot.goals) {
    lines.push(
      [g.name, g.category, g.targetDate, g.targetAmountInr, g.currentAmountInr, g.progressPct, g.monthlyRequiredInr]
        .map(escapeCsvCell)
        .join(",")
    );
  }
  lines.push("");

  lines.push("SECTION,TRANSACTIONS");
  lines.push("Date,Type,Category,Amount Native,Currency,Amount INR,Source Account,Destination Account,Note");
  for (const t of snapshot.transactions) {
    lines.push(
      [t.occurredAt, t.entryType, t.category, t.amountNative, t.currency, t.amountInr, t.sourceAccount, t.destinationAccount, t.note]
        .map(escapeCsvCell)
        .join(",")
    );
  }

  return lines.join("\n");
}

function fmtInrAscii(n: number): string {
  return `Rs. ${Math.round(n).toLocaleString("en-IN")}`;
}

export async function snapshotToPdfDocumentBytes(snapshot: FinancialReportSnapshot): Promise<Uint8Array> {
  const doc = await PDFDocument.create();
  const font = await doc.embedFont(StandardFonts.Helvetica);
  const bold = await doc.embedFont(StandardFonts.HelveticaBold);

  let page = doc.addPage([595.28, 841.89]);
  let y = 795;

  const drawLine = (text: string, size = 10, isBold = false, color = rgb(0.12, 0.14, 0.18)) => {
    if (y < 55) {
      page = doc.addPage([595.28, 841.89]);
      y = 795;
    }
    const clean = text.replace(/[^\x20-\x7E]/g, " ");
    page.drawText(clean.slice(0, 105), {
      x: 42,
      y,
      size,
      font: isBold ? bold : font,
      color,
    });
    y -= size + 6;
  };

  drawLine("FinLedger Personal Finance Report", 16, true);
  drawLine(
    `Period: ${snapshot.period.fromDate} to ${snapshot.period.toDate} | FX: 1 USD = Rs. ${snapshot.fxRateUsdToInr}`,
    9,
    false,
    rgb(0.35, 0.4, 0.45)
  );
  y -= 8;

  drawLine("1. Cashflow Summary", 12, true);
  drawLine(`Income / Salary: ${fmtInrAscii(snapshot.cashflowSummary.totalIncomeInr)}`);
  drawLine(`True Expenses: ${fmtInrAscii(snapshot.cashflowSummary.totalExpensesInr)}`);
  drawLine(
    `Saved / Invested: ${fmtInrAscii(snapshot.cashflowSummary.totalSavedInr)} (${snapshot.cashflowSummary.savingsRatePct}% savings rate)`
  );
  drawLine(`Self Bank Transfers (Excluded): ${fmtInrAscii(snapshot.cashflowSummary.totalTransfersInr)}`);
  if (snapshot.expensesByCategory.length > 0) {
    drawLine("Expenses by Category:", 10, true);
    for (const c of snapshot.expensesByCategory) {
      drawLine(`  - ${c.category}: ${fmtInrAscii(c.amountInr)}`, 9);
    }
  }
  y -= 6;

  drawLine("2. Accounts & Savings", 12, true);
  for (const a of snapshot.accountsAndSavings) {
    drawLine(`- ${a.name} [${a.category}]: ${fmtInrAscii(a.balanceInr)} (${a.interestRatePct}% p.a.)`, 9);
  }
  y -= 6;

  drawLine("3. Investment Portfolio", 12, true);
  for (const h of snapshot.investments) {
    const label = h.symbol ? `${h.name} (${h.symbol})` : h.name;
    const pnlTxt = h.unrealizedPnlInr !== null ? fmtInrAscii(h.unrealizedPnlInr) : "N/A";
    drawLine(
      `- ${label} (${h.assetClass}) | Invested: ${fmtInrAscii(h.investedAmountInr)} | Current: ${fmtInrAscii(h.currentValueInr)} | PnL: ${pnlTxt}`,
      9
    );
  }
  y -= 6;

  drawLine("4. Financial Goals", 12, true);
  for (const g of snapshot.goals) {
    drawLine(
      `- ${g.name}: ${fmtInrAscii(g.currentAmountInr)} / ${fmtInrAscii(g.targetAmountInr)} (${g.progressPct}%) | Need ${fmtInrAscii(g.monthlyRequiredInr)}/mo`,
      9
    );
  }
  y -= 6;

  drawLine(`5. Period Transactions (${snapshot.transactions.length})`, 12, true);
  for (const t of snapshot.transactions.slice(0, 80)) {
    drawLine(
      `${t.occurredAt} | ${t.entryType} | ${fmtInrAscii(t.amountInr)} | ${t.sourceAccount} -> ${t.destinationAccount} | ${t.note}`,
      8
    );
  }

  return doc.save();
}
