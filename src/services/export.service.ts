import { and, desc, eq, gte, lte } from "drizzle-orm";
import { PDFDocument, StandardFonts, rgb } from "pdf-lib";
import type { AppDb } from "@/db/client";
import { accounts, categories, holdings, transactions, users } from "@/db/schema";
import { computeHoldingTotals } from "@/lib/holdings-math";
import { convertToInrMinor, fromMicroUnits, fromMinorUnits, type CurrencyCode } from "@/lib/money";
import { listGoalsWithProgress } from "./goals.service";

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

export function buildFinancialSnapshot(
  db: AppDb,
  uid: string,
  fromDate: string,
  toDate: string
): FinancialReportSnapshot {
  const user = db.select().from(users).where(eq(users.id, uid)).get();
  const usdInrRateMinor = user?.usdInrRateMinor ?? 8400;

  const userAccounts = db
    .select()
    .from(accounts)
    .where(and(eq(accounts.ownerId, uid), eq(accounts.isArchived, 0)))
    .all();
  const acctMap = new Map(userAccounts.map((a) => [a.id, a.name]));

  const userCategories = db.select().from(categories).where(eq(categories.ownerId, uid)).all();
  const catMap = new Map(userCategories.map((c) => [c.id, c]));

  const periodTx = db
    .select()
    .from(transactions)
    .where(
      and(
        eq(transactions.ownerId, uid),
        gte(transactions.occurredAt, fromDate),
        lte(transactions.occurredAt, toDate)
      )
    )
    .orderBy(desc(transactions.occurredAt))
    .all();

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
    const catObj = userCategories.find((c) => c.name === category);
    return {
      category,
      amountInr: fromMinorUnits(amountMinor),
      budgetInr: fromMinorUnits(catObj?.monthlyBudgetMinor ?? 0),
    };
  });

  const userHoldings = db.select().from(holdings).where(eq(holdings.ownerId, uid)).all();
  const mappedHoldings = userHoldings.map((h) => {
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

  const goalsProgress = listGoalsWithProgress(db, uid, usdInrRateMinor).map((g) => ({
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
    totalIncomeMinor > 0
      ? Math.round((totalSavedMinor / totalIncomeMinor) * 1000) / 10
      : 0;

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
    accountsAndSavings: userAccounts.map((a) => ({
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

export function snapshotToCsv(snapshot: FinancialReportSnapshot): string {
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

export async function snapshotToPdfBytes(snapshot: FinancialReportSnapshot): Promise<Uint8Array> {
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
  drawLine(`Period: ${snapshot.period.fromDate} to ${snapshot.period.toDate} | FX: 1 USD = Rs. ${snapshot.fxRateUsdToInr}`, 9, false, rgb(0.35, 0.4, 0.45));
  y -= 8;

  drawLine("1. Cashflow Summary", 12, true);
  drawLine(`Income / Salary: ${fmtInrAscii(snapshot.cashflowSummary.totalIncomeInr)}`);
  drawLine(`True Expenses: ${fmtInrAscii(snapshot.cashflowSummary.totalExpensesInr)}`);
  drawLine(`Saved / Invested: ${fmtInrAscii(snapshot.cashflowSummary.totalSavedInr)} (${snapshot.cashflowSummary.savingsRatePct}% savings rate)`);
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
    drawLine(`- ${label} (${h.assetClass}) | Invested: ${fmtInrAscii(h.investedAmountInr)} | Current: ${fmtInrAscii(h.currentValueInr)} | PnL: ${pnlTxt}`, 9);
  }
  y -= 6;

  drawLine("4. Financial Goals", 12, true);
  for (const g of snapshot.goals) {
    drawLine(`- ${g.name}: ${fmtInrAscii(g.currentAmountInr)} / ${fmtInrAscii(g.targetAmountInr)} (${g.progressPct}%) | Need ${fmtInrAscii(g.monthlyRequiredInr)}/mo`, 9);
  }
  y -= 6;

  drawLine(`5. Period Transactions (${snapshot.transactions.length})`, 12, true);
  for (const t of snapshot.transactions.slice(0, 80)) {
    drawLine(`${t.occurredAt} | ${t.entryType} | ${fmtInrAscii(t.amountInr)} | ${t.sourceAccount} -> ${t.destinationAccount} | ${t.note}`, 8);
  }

  return doc.save();
}
