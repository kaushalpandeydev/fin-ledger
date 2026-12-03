import { desc, eq } from "drizzle-orm";
import type { AppDb } from "@/db/client";
import { accounts, categories, holdings, investmentContributions, transactions, users } from "@/db/schema";
import { convertToInrMinor, type CurrencyCode } from "@/lib/money";

export type ReportMode = "month" | "range" | "all";
export type ReportScope = "filtered" | "all";
export type CompareMode = "none" | "previous" | "month" | "past_aggregate";
export type PastAggregateStat = "avg" | "total";

export type ReportsQueryInput = {
  mode?: ReportMode;
  month?: string;
  fromDate?: string;
  toDate?: string;
  investmentScope?: ReportScope;
  expenseScope?: ReportScope;
  compareMode?: CompareMode;
  compareMonth?: string;
  pastAggregateStat?: PastAggregateStat;
  expenseCategoryId?: string;
};

type DateWindow = {
  from: string | null;
  to: string | null;
  label: string;
  divisor?: number;
};

export type CashflowSummary = {
  incomeMinor: number;
  expenseMinor: number;
  savingMinor: number;
  savingsRatePct: number;
};

export type InvestmentBucketKey = "mf" | "equity" | "us" | "bank" | "rd" | "fd_ppf";

export type InvestmentBreakdownItem = {
  key: InvestmentBucketKey;
  label: string;
  primaryMinor: number;
  compareMinor: number | null;
};

export type ExpenseBreakdownItem = {
  categoryId: string;
  categoryName: string;
  primaryMinor: number;
  compareMinor: number | null;
  count: number;
};

export type ExpenseRecordItem = {
  id: string;
  entryType: string;
  occurredAt: string;
  amountMinor: number;
  currency: string;
  amountInrMinor: number;
  note: string;
  sourceAccountName: string | null;
  categoryName: string;
};

export type ReportsResponse = {
  usdInrRateMinor: number;
  periodLabel: string;
  compareLabel: string | null;
  periodCashflow: {
    primary: CashflowSummary;
    compare: CashflowSummary | null;
  };
  allTimeTotals: CashflowSummary;
  investmentBreakdown: InvestmentBreakdownItem[];
  expenseBreakdown: ExpenseBreakdownItem[];
  selectedExpenseRecords: ExpenseRecordItem[];
  availableMonths: string[];
};

const INVESTMENT_BUCKETS: Array<{ key: InvestmentBucketKey; label: string }> = [
  { key: "mf", label: "Mutual Funds" },
  { key: "equity", label: "Indian Equity" },
  { key: "us", label: "US & RSUs" },
  { key: "bank", label: "Bank Savings" },
  { key: "rd", label: "Recurring Deposit" },
  { key: "fd_ppf", label: "FD & PPF/EPF" },
];

function monthBounds(ym: string): { from: string; to: string } {
  const [yStr, mStr] = ym.split("-");
  const y = Number(yStr);
  const m = Number(mStr);
  const lastDay = new Date(Date.UTC(y, m, 0)).getUTCDate();
  return {
    from: `${ym}-01`,
    to: `${ym}-${String(lastDay).padStart(2, "0")}`,
  };
}

function shiftMonth(ym: string, deltaMonths: number): string {
  const [yStr, mStr] = ym.split("-");
  const d = new Date(Date.UTC(Number(yStr), Number(mStr) - 1 + deltaMonths, 1));
  return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, "0")}`;
}

function addDaysIso(isoDate: string, deltaDays: number): string {
  const [y, m, d] = isoDate.split("-").map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d + deltaDays));
  return dt.toISOString().slice(0, 10);
}

function diffDaysInclusive(from: string, to: string): number {
  const a = Date.parse(`${from}T00:00:00Z`);
  const b = Date.parse(`${to}T00:00:00Z`);
  return Math.max(1, Math.round((b - a) / 86_400_000) + 1);
}

function isInWindow(occurredAt: string, w: DateWindow): boolean {
  if (w.from && occurredAt < w.from) return false;
  if (w.to && occurredAt > w.to) return false;
  return true;
}

function resolvePrimaryWindow(input: ReportsQueryInput): DateWindow {
  const now = new Date();
  const currentYm = `${now.getUTCFullYear()}-${String(now.getUTCMonth() + 1).padStart(2, "0")}`;
  const mode = input.mode ?? "month";

  if (mode === "all") {
    return { from: null, to: null, label: "All Time" };
  }

  if (mode === "range") {
    const rawFrom = input.fromDate ?? `${currentYm}-01`;
    const rawTo = input.toDate ?? monthBounds(currentYm).to;
    const from = rawFrom <= rawTo ? rawFrom : rawTo;
    const to = rawFrom <= rawTo ? rawTo : rawFrom;
    return { from, to, label: `${from} to ${to}` };
  }

  const ym = input.month ?? currentYm;
  const bounds = monthBounds(ym);
  return { from: bounds.from, to: bounds.to, label: ym };
}

function resolveCompareWindow(
  input: ReportsQueryInput,
  primary: DateWindow,
  allDates: string[]
): DateWindow | null {
  const compareMode = input.compareMode ?? "none";
  if (compareMode === "none") return null;

  if (compareMode === "month") {
    const fallbackYm = primary.from ? shiftMonth(primary.from.slice(0, 7), -1) : shiftMonth(new Date().toISOString().slice(0, 7), -1);
    const ym = input.compareMonth ?? fallbackYm;
    const bounds = monthBounds(ym);
    return { from: bounds.from, to: bounds.to, label: ym };
  }

  if (compareMode === "previous") {
    if (!primary.from || !primary.to) return null;
    if ((input.mode ?? "month") === "month") {
      const prevYm = shiftMonth(primary.from.slice(0, 7), -1);
      const bounds = monthBounds(prevYm);
      return { from: bounds.from, to: bounds.to, label: prevYm };
    }
    const spanDays = diffDaysInclusive(primary.from, primary.to);
    const prevTo = addDaysIso(primary.from, -1);
    const prevFrom = addDaysIso(prevTo, -(spanDays - 1));
    return { from: prevFrom, to: prevTo, label: `${prevFrom} to ${prevTo}` };
  }

  // past_aggregate
  if (!primary.from) return null;
  const priorCutoff = addDaysIso(primary.from, -1);
  const stat = input.pastAggregateStat ?? "avg";
  if (stat === "total") {
    return { from: null, to: priorCutoff, label: `All Past Total (< ${primary.from})`, divisor: 1 };
  }
  const distinctMonths = new Set(allDates.filter((d) => d <= priorCutoff).map((d) => d.slice(0, 7)));
  const divisor = Math.max(1, distinctMonths.size);
  return {
    from: null,
    to: priorCutoff,
    label: `Past Monthly Avg (${divisor} mo)`,
    divisor,
  };
}

function scaleMinor(val: number, divisor?: number): number {
  if (!divisor || divisor <= 1) return val;
  return Math.round(val / divisor);
}

export function getReportsData(db: AppDb, uid: string, input: ReportsQueryInput = {}): ReportsResponse {
  const user = db.select().from(users).where(eq(users.id, uid)).get();
  const usdInrRateMinor = user?.usdInrRateMinor ?? 8400;

  const userAccounts = db.select().from(accounts).where(eq(accounts.ownerId, uid)).all();
  const userCategories = db.select().from(categories).where(eq(categories.ownerId, uid)).all();
  const userHoldings = db.select().from(holdings).where(eq(holdings.ownerId, uid)).all();

  const txRows = db
    .select()
    .from(transactions)
    .where(eq(transactions.ownerId, uid))
    .orderBy(desc(transactions.occurredAt), desc(transactions.createdAt))
    .all();

  const contribRows = db
    .select()
    .from(investmentContributions)
    .where(eq(investmentContributions.ownerId, uid))
    .all();

  const acctMap = new Map(userAccounts.map((a) => [a.id, a]));
  const catMap = new Map(userCategories.map((c) => [c.id, c.name]));
  const holdingMap = new Map(userHoldings.map((h) => [h.id, h]));

  const linkedContribTxIds = new Set(
    contribRows.map((c) => c.transactionId).filter((id): id is string => Boolean(id))
  );

  const allDates = [
    ...txRows.map((t) => t.occurredAt),
    ...contribRows.map((c) => c.occurredAt),
  ];

  const availableMonths = Array.from(new Set(allDates.map((d) => d.slice(0, 7)))).sort((a, b) =>
    b.localeCompare(a)
  );

  const primaryWindow = resolvePrimaryWindow(input);
  const compareWindow = resolveCompareWindow(input, primaryWindow, allDates);

  const computeCashflow = (w: DateWindow): CashflowSummary => {
    let incomeMinor = 0;
    let expenseMinor = 0;
    let savingMinor = 0;

    for (const t of txRows) {
      if (!isInWindow(t.occurredAt, w)) continue;
      const inr = convertToInrMinor(t.amountMinor, t.currency as CurrencyCode, usdInrRateMinor);
      if (t.entryType === "salary_credit") incomeMinor += inr;
      else if (t.entryType === "expense") expenseMinor += inr;
      else if (t.entryType === "expense_refund") expenseMinor -= inr;
      else if (t.entryType === "saving") savingMinor += inr;
    }

    for (const c of contribRows) {
      if (c.transactionId) continue;
      if (!isInWindow(c.occurredAt, w)) continue;
      savingMinor += convertToInrMinor(c.amountMinor, c.currency as CurrencyCode, usdInrRateMinor);
    }

    const scaledIncome = scaleMinor(incomeMinor, w.divisor);
    const scaledExpense = scaleMinor(expenseMinor, w.divisor);
    const scaledSaving = scaleMinor(savingMinor, w.divisor);

    return {
      incomeMinor: scaledIncome,
      expenseMinor: scaledExpense,
      savingMinor: scaledSaving,
      savingsRatePct: scaledIncome > 0 ? Math.round((scaledSaving / scaledIncome) * 1000) / 10 : 0,
    };
  };

  const computeInvestments = (w: DateWindow): Record<InvestmentBucketKey, number> => {
    const totals: Record<InvestmentBucketKey, number> = {
      mf: 0,
      equity: 0,
      us: 0,
      bank: 0,
      rd: 0,
      fd_ppf: 0,
    };

    for (const c of contribRows) {
      if (!isInWindow(c.occurredAt, w)) continue;
      const h = holdingMap.get(c.holdingId);
      const inr = convertToInrMinor(c.amountMinor, c.currency as CurrencyCode, usdInrRateMinor);
      if (!h) continue;
      if (h.assetClass === "mutual_fund") totals.mf += inr;
      else if (h.assetClass === "indian_stock") totals.equity += inr;
      else if (h.assetClass === "us_stock" || h.assetClass === "company_rsu") totals.us += inr;
    }

    for (const t of txRows) {
      if (t.entryType !== "saving") continue;
      if (linkedContribTxIds.has(t.id)) continue;
      if (!isInWindow(t.occurredAt, w)) continue;
      const inr = convertToInrMinor(t.amountMinor, t.currency as CurrencyCode, usdInrRateMinor);
      const destCat = t.destinationAccountId ? acctMap.get(t.destinationAccountId)?.category : undefined;

      if (destCat === "debt_mf") totals.mf += inr;
      else if (destCat === "recurring_deposit") totals.rd += inr;
      else if (destCat === "fixed_deposit" || destCat === "ppf_epf") totals.fd_ppf += inr;
      else totals.bank += inr;
    }

    if (w.divisor && w.divisor > 1) {
      for (const k of Object.keys(totals) as InvestmentBucketKey[]) {
        totals[k] = scaleMinor(totals[k], w.divisor);
      }
    }

    return totals;
  };

  const computeExpenses = (w: DateWindow): Map<string, { minor: number; count: number; name: string }> => {
    const map = new Map<string, { minor: number; count: number; name: string }>();
    for (const t of txRows) {
      if (t.entryType !== "expense" && t.entryType !== "expense_refund") continue;
      if (!isInWindow(t.occurredAt, w)) continue;
      const key = t.categoryId ?? "uncategorized";
      const name = t.categoryId ? catMap.get(t.categoryId) ?? "Uncategorized" : "Uncategorized";
      const inr = convertToInrMinor(t.amountMinor, t.currency as CurrencyCode, usdInrRateMinor);
      const signedInr = t.entryType === "expense_refund" ? -inr : inr;
      const prev = map.get(key) ?? { minor: 0, count: 0, name };
      prev.minor += signedInr;
      prev.count += 1;
      map.set(key, prev);
    }

    if (w.divisor && w.divisor > 1) {
      for (const v of map.values()) {
        v.minor = scaleMinor(v.minor, w.divisor);
      }
    }
    return map;
  };

  const allTimeWindow: DateWindow = { from: null, to: null, label: "All Time" };
  const invWindow = input.investmentScope === "all" ? allTimeWindow : primaryWindow;
  const expWindow = input.expenseScope === "all" ? allTimeWindow : primaryWindow;

  const primaryInv = computeInvestments(invWindow);
  const compareInv =
    compareWindow && input.investmentScope !== "all" ? computeInvestments(compareWindow) : null;

  const investmentBreakdown: InvestmentBreakdownItem[] = INVESTMENT_BUCKETS.map((b) => ({
    key: b.key,
    label: b.label,
    primaryMinor: primaryInv[b.key],
    compareMinor: compareInv ? compareInv[b.key] : null,
  }));

  const primaryExp = computeExpenses(expWindow);
  const compareExp =
    compareWindow && input.expenseScope !== "all" ? computeExpenses(compareWindow) : null;

  const allExpKeys = new Set<string>([
    ...primaryExp.keys(),
    ...(compareExp ? compareExp.keys() : []),
  ]);

  const expenseBreakdown: ExpenseBreakdownItem[] = Array.from(allExpKeys)
    .map((key) => {
      const p = primaryExp.get(key);
      const c = compareExp?.get(key);
      return {
        categoryId: key,
        categoryName: p?.name ?? c?.name ?? "Uncategorized",
        primaryMinor: p?.minor ?? 0,
        compareMinor: compareExp ? c?.minor ?? 0 : null,
        count: p?.count ?? 0,
      };
    })
    .sort((a, b) => b.primaryMinor - a.primaryMinor);

  const selectedExpenseRecords: ExpenseRecordItem[] = [];
  if (input.expenseCategoryId) {
    for (const t of txRows) {
      if (t.entryType !== "expense" && t.entryType !== "expense_refund") continue;
      if (!isInWindow(t.occurredAt, expWindow)) continue;
      const key = t.categoryId ?? "uncategorized";
      if (key !== input.expenseCategoryId) continue;
      const acctId = t.entryType === "expense_refund" ? t.destinationAccountId : t.sourceAccountId;
      selectedExpenseRecords.push({
        id: t.id,
        entryType: t.entryType,
        occurredAt: t.occurredAt,
        amountMinor: t.amountMinor,
        currency: t.currency,
        amountInrMinor: convertToInrMinor(t.amountMinor, t.currency as CurrencyCode, usdInrRateMinor),
        note: t.note,
        sourceAccountName: acctId ? acctMap.get(acctId)?.name ?? null : null,
        categoryName: t.categoryId ? catMap.get(t.categoryId) ?? "Uncategorized" : "Uncategorized",
      });
    }
  }

  return {
    usdInrRateMinor,
    periodLabel: primaryWindow.label,
    compareLabel: compareWindow ? compareWindow.label : null,
    periodCashflow: {
      primary: computeCashflow(primaryWindow),
      compare: compareWindow ? computeCashflow(compareWindow) : null,
    },
    allTimeTotals: computeCashflow(allTimeWindow),
    investmentBreakdown,
    expenseBreakdown,
    selectedExpenseRecords,
    availableMonths,
  };
}
