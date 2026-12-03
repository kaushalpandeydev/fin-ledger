import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { closeEncryptedDb, getDb } from "@/db/client";
import { clearActiveVaultKey } from "@/lib/security/crypto";
import { signupPrimaryUser } from "@/services/auth.service";
import { addHoldingContribution, createUserHolding } from "@/services/holdings.service";
import {
  createLedgerTransaction,
  createUserAccount,
  createUserCategory,
  deleteLedgerTransaction,
  listUserAccounts,
  updateLedgerTransaction,
} from "@/services/ledger.service";
import { getDashboardOverview } from "@/services/overview.service";
import { getReportsData } from "@/services/reports.service";

const tmpDirs: string[] = [];

async function initUser() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "finledger-reports-"));
  tmpDirs.push(dir);
  process.env.DATA_DIR = dir;
  clearActiveVaultKey();
  closeEncryptedDb();
  const res = await signupPrimaryUser("reporter", "StrongPass123");
  return res.uid;
}

afterEach(() => {
  clearActiveVaultKey();
  closeEncryptedDb();
  for (const dir of tmpDirs.splice(0)) {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

describe("Reports Service", () => {
  it("computes monthly cashflow, all-time totals, investment breakdown without double-counting, and expense drill-down", async () => {
    const uid = await initUser();
    const db = getDb();

    const salaryAcct = createUserAccount(db, uid, {
      name: "HDFC Salary",
      category: "bank_checking",
      institution: "HDFC",
      currency: "INR",
      balance: 200000,
      interestRatePct: 3,
      visibility: "personal",
    });

    const savingsAcct = createUserAccount(db, uid, {
      name: "SBI Savings",
      category: "bank_savings",
      institution: "SBI",
      currency: "INR",
      balance: 50000,
      interestRatePct: 3,
      visibility: "personal",
    });

    const rdAcct = createUserAccount(db, uid, {
      name: "HDFC RD",
      category: "recurring_deposit",
      institution: "HDFC",
      currency: "INR",
      balance: 10000,
      interestRatePct: 7,
      visibility: "personal",
    });

    const foodCat = createUserCategory(db, uid, { name: "Food", kind: "expense", monthlyBudget: 15000 });
    const travelCat = createUserCategory(db, uid, { name: "Travel", kind: "expense", monthlyBudget: 10000 });

    // October 2026
    createLedgerTransaction(db, uid, 8400, {
      entryType: "salary_credit",
      amount: 100000,
      currency: "INR",
      occurredAt: "2026-10-01",
      destinationAccountId: salaryAcct.id,
      note: "Oct Salary",
      visibility: "personal",
    });
    createLedgerTransaction(db, uid, 8400, {
      entryType: "expense",
      amount: 8000,
      currency: "INR",
      occurredAt: "2026-10-10",
      sourceAccountId: salaryAcct.id,
      categoryId: foodCat.id,
      note: "Oct Groceries",
      visibility: "personal",
    });

    // November 2026
    createLedgerTransaction(db, uid, 8400, {
      entryType: "salary_credit",
      amount: 120000,
      currency: "INR",
      occurredAt: "2026-11-01",
      destinationAccountId: salaryAcct.id,
      note: "Nov Salary",
      visibility: "personal",
    });
    createLedgerTransaction(db, uid, 8400, {
      entryType: "expense",
      amount: 12000,
      currency: "INR",
      occurredAt: "2026-11-05",
      sourceAccountId: salaryAcct.id,
      categoryId: foodCat.id,
      note: "Nov Dinner",
      visibility: "personal",
    });
    createLedgerTransaction(db, uid, 8400, {
      entryType: "saving",
      amount: 10000,
      currency: "INR",
      occurredAt: "2026-11-12",
      sourceAccountId: salaryAcct.id,
      destinationAccountId: rdAcct.id,
      note: "Nov RD",
      visibility: "personal",
    });

    // December 2026
    createLedgerTransaction(db, uid, 8400, {
      entryType: "salary_credit",
      amount: 150000,
      currency: "INR",
      occurredAt: "2026-12-01",
      destinationAccountId: salaryAcct.id,
      note: "Dec Salary",
      visibility: "personal",
    });
    createLedgerTransaction(db, uid, 8400, {
      entryType: "expense",
      amount: 5000,
      currency: "INR",
      occurredAt: "2026-12-02",
      sourceAccountId: salaryAcct.id,
      categoryId: foodCat.id,
      note: "Dec Lunch",
      visibility: "personal",
    });
    createLedgerTransaction(db, uid, 8400, {
      entryType: "expense",
      amount: 7000,
      currency: "INR",
      occurredAt: "2026-12-03",
      sourceAccountId: salaryAcct.id,
      categoryId: travelCat.id,
      note: "Flight",
      visibility: "personal",
    });
    createLedgerTransaction(db, uid, 8400, {
      entryType: "saving",
      amount: 15000,
      currency: "INR",
      occurredAt: "2026-12-04",
      sourceAccountId: salaryAcct.id,
      destinationAccountId: savingsAcct.id,
      note: "Bank buffer",
      visibility: "personal",
    });

    // Bank-funded Mutual Fund (creates both investment_contribution and saving transaction)
    const mfHolding = createUserHolding(db, uid, 8400, {
      assetClass: "mutual_fund",
      symbol: "PPFAS",
      name: "Parag Parikh Flexi Cap",
      platform: "Zerodha",
      currency: "INR",
      valuationMode: "amount",
      investedAmount: 0,
      units: 0,
      avgBuyPrice: 0,
      currentPrice: 0,
      vestedUnits: 0,
      unvestedUnits: 0,
      visibility: "personal",
    });
    addHoldingContribution(db, uid, 8400, mfHolding.id, {
      contributionType: "sip",
      amount: 20000,
      occurredAt: "2026-12-05",
      sourceAccountId: salaryAcct.id,
      note: "Dec SIP",
    });

    // Unlinked US RSU contribution (no bank transactionId)
    const usHolding = createUserHolding(db, uid, 8400, {
      assetClass: "us_stock",
      symbol: "GOOG",
      name: "Alphabet",
      platform: "Schwab",
      currency: "USD",
      valuationMode: "amount",
      investedAmount: 0,
      units: 0,
      avgBuyPrice: 0,
      currentPrice: 0,
      vestedUnits: 0,
      unvestedUnits: 0,
      visibility: "personal",
    });
    addHoldingContribution(db, uid, 8400, usHolding.id, {
      contributionType: "lumpsum",
      amount: 100, // $100 -> 8400 INR
      occurredAt: "2026-12-06",
      sourceAccountId: null,
      note: "US Vest",
    });

    // 1. Check Dec 2026 vs Previous Month (Nov 2026) + Food drill-down
    const decReport = getReportsData(db, uid, {
      mode: "month",
      month: "2026-12",
      compareMode: "previous",
      expenseCategoryId: foodCat.id,
    });

    expect(decReport.periodCashflow.primary.incomeMinor).toBe(15000000);
    expect(decReport.periodCashflow.primary.expenseMinor).toBe(1200000); // 5000 + 7000
    // Saving = 15000 (bank) + 20000 (MF, not double-counted) + 8400 (US $100) = 43400 INR
    expect(decReport.periodCashflow.primary.savingMinor).toBe(4340000);

    // Compare (Nov 2026)
    expect(decReport.compareLabel).toBe("2026-11");
    expect(decReport.periodCashflow.compare?.incomeMinor).toBe(12000000);
    expect(decReport.periodCashflow.compare?.expenseMinor).toBe(1200000);
    expect(decReport.periodCashflow.compare?.savingMinor).toBe(1000000);

    // All-time totals (Oct + Nov + Dec)
    expect(decReport.allTimeTotals.incomeMinor).toBe(37000000); // 100k + 120k + 150k
    expect(decReport.allTimeTotals.expenseMinor).toBe(3200000); // 8k + 12k + 12k
    expect(decReport.allTimeTotals.savingMinor).toBe(5340000); // 10k + 43.4k

    // Investment breakdown for Dec
    const byKey = new Map(decReport.investmentBreakdown.map((b) => [b.key, b]));
    expect(byKey.get("mf")?.primaryMinor).toBe(2000000);
    expect(byKey.get("us")?.primaryMinor).toBe(840000);
    expect(byKey.get("bank")?.primaryMinor).toBe(1500000);
    expect(byKey.get("rd")?.primaryMinor).toBe(0);
    expect(byKey.get("rd")?.compareMinor).toBe(1000000); // Nov RD

    // Expense drill-down for Food in Dec
    expect(decReport.selectedExpenseRecords).toHaveLength(1);
    expect(decReport.selectedExpenseRecords[0]?.note).toBe("Dec Lunch");
    expect(decReport.selectedExpenseRecords[0]?.amountInrMinor).toBe(500000);

    // 2. Check Past Aggregate (Monthly Avg of Oct + Nov)
    const pastAvgReport = getReportsData(db, uid, {
      mode: "month",
      month: "2026-12",
      compareMode: "past_aggregate",
      pastAggregateStat: "avg",
    });
    // Oct (100k) + Nov (120k) = 220k / 2 months = 110k
    expect(pastAvgReport.periodCashflow.compare?.incomeMinor).toBe(11000000);
    // Oct (8k) + Nov (12k) = 20k / 2 = 10k
    expect(pastAvgReport.periodCashflow.compare?.expenseMinor).toBe(1000000);

    // 3. Check Custom Date Range + Full Data Expense Scope
    const rangeReport = getReportsData(db, uid, {
      mode: "range",
      fromDate: "2026-12-01",
      toDate: "2026-12-02",
      expenseScope: "all",
      expenseCategoryId: foodCat.id,
    });
    expect(rangeReport.periodCashflow.primary.incomeMinor).toBe(15000000);
    expect(rangeReport.periodCashflow.primary.expenseMinor).toBe(500000); // only Dec 2
    // Full Data expense drill-down for Food includes Oct, Nov, Dec (3 records)
    expect(rangeReport.selectedExpenseRecords).toHaveLength(3);
  });

  it("excludes adjustment entries from income and supports reclassifying salary_credit, category, and note", async () => {
    const uid = await initUser();
    const db = getDb();

    const bank = createUserAccount(db, uid, {
      name: "HDFC Salary",
      category: "bank_checking",
      institution: "HDFC",
      currency: "INR",
      balance: 10000,
      interestRatePct: 3,
      visibility: "personal",
    });

    const catA = createUserCategory(db, uid, { name: "Dining Out", kind: "expense", monthlyBudget: 5000 });
    const catB = createUserCategory(db, uid, { name: "Other", kind: "income", monthlyBudget: 0 });

    const realSalary = createLedgerTransaction(db, uid, 8400, {
      entryType: "salary_credit",
      amount: 100000,
      currency: "INR",
      occurredAt: "2026-12-01",
      destinationAccountId: bank.id,
      note: "Monthly Salary",
      visibility: "personal",
    });

    const dummyCredit = createLedgerTransaction(db, uid, 8400, {
      entryType: "salary_credit",
      amount: 5000,
      currency: "INR",
      occurredAt: "2026-12-03",
      destinationAccountId: bank.id,
      categoryId: catA.id,
      note: "Dummy - to adjust the balance",
      visibility: "personal",
    });

    const directAdjustment = createLedgerTransaction(db, uid, 8400, {
      entryType: "adjustment",
      amount: 1000,
      currency: "INR",
      occurredAt: "2026-12-03",
      destinationAccountId: bank.id,
      note: "Received Payment",
      visibility: "personal",
    });

    // Before reclassifying: income = 100k + 5k = 105k (directAdjustment 1k is excluded)
    let report = getReportsData(db, uid, { mode: "month", month: "2026-12" });
    expect(report.periodCashflow.primary.incomeMinor).toBe(10500000);

    // Reclassify dummyCredit -> adjustment, clear category, update note
    const updated = updateLedgerTransaction(db, uid, dummyCredit.id, {
      entryType: "adjustment",
      categoryId: null,
      note: "Opening balance fix",
    });
    expect(updated?.entryType).toBe("adjustment");
    expect(updated?.categoryId).toBeNull();
    expect(updated?.note).toBe("Opening balance fix");

    // Update category & note on realSalary
    const updatedSalary = updateLedgerTransaction(db, uid, realSalary.id, {
      categoryId: catB.id,
      note: "Dec Salary",
    });
    expect(updatedSalary?.categoryId).toBe(catB.id);
    expect(updatedSalary?.note).toBe("Dec Salary");

    // After reclassifying: only realSalary (100k) counts as income in both Reports and Overview
    report = getReportsData(db, uid, { mode: "month", month: "2026-12" });
    expect(report.periodCashflow.primary.incomeMinor).toBe(10000000);
    const overview = getDashboardOverview(db, uid, "2026-12");
    expect(overview.monthlyIncomeMinor).toBe(10000000);

    // Bank balance includes all three credits: 10k + 100k + 5k + 1k = 116k
    const accts = listUserAccounts(db, uid);
    expect(accts[0]?.balanceMinor).toBe(11600000);

    // Deleting an adjustment atomically reverses its credit
    deleteLedgerTransaction(db, uid, 8400, directAdjustment.id);
    const acctsAfterDelete = listUserAccounts(db, uid);
    expect(acctsAfterDelete[0]?.balanceMinor).toBe(11500000);
  });

  it("nets expense_refund against its expense category in overview, reports, and drill-down while keeping bank balance exact", async () => {
    const uid = await initUser();
    const db = getDb();

    const bank = createUserAccount(db, uid, {
      name: "HDFC Salary",
      category: "bank_checking",
      institution: "HDFC",
      currency: "INR",
      balance: 100000,
      interestRatePct: 3,
      visibility: "personal",
    });

    const rentCat = createUserCategory(db, uid, { name: "Home Rent", kind: "expense", monthlyBudget: 25000 });

    createLedgerTransaction(db, uid, 8400, {
      entryType: "expense",
      amount: 42000,
      currency: "INR",
      occurredAt: "2026-12-01",
      sourceAccountId: bank.id,
      categoryId: rentCat.id,
      note: "Full rent paid",
      visibility: "personal",
    });

    createLedgerTransaction(db, uid, 8400, {
      entryType: "expense_refund",
      amount: 21000,
      currency: "INR",
      occurredAt: "2026-12-02",
      destinationAccountId: bank.id,
      categoryId: rentCat.id,
      note: "50% from wife",
      visibility: "personal",
    });

    // Bank balance: 100k - 42k + 21k = 79k
    const accts = listUserAccounts(db, uid);
    expect(accts[0]?.balanceMinor).toBe(7900000);

    // Overview: Income = 0, Expense = 21k
    const overview = getDashboardOverview(db, uid, "2026-12");
    expect(overview.monthlyIncomeMinor).toBe(0);
    expect(overview.monthlyExpenseMinor).toBe(2100000);

    // Reports: Expense = 21k, Home Rent = 21k, drill-down shows both records
    const report = getReportsData(db, uid, {
      mode: "month",
      month: "2026-12",
      expenseCategoryId: rentCat.id,
    });
    expect(report.periodCashflow.primary.incomeMinor).toBe(0);
    expect(report.periodCashflow.primary.expenseMinor).toBe(2100000);
    expect(report.expenseBreakdown).toHaveLength(1);
    expect(report.expenseBreakdown[0]?.primaryMinor).toBe(2100000);
    expect(report.selectedExpenseRecords).toHaveLength(2);
    expect(report.selectedExpenseRecords.map((r) => r.entryType).sort()).toEqual(["expense", "expense_refund"]);
  });
});
