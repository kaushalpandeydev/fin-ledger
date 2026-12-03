import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { closeEncryptedDb, getDb } from "@/db/client";
import { clearActiveVaultKey } from "@/lib/security/crypto";
import { signupPrimaryUser } from "@/services/auth.service";
import {
  createLedgerTransaction,
  createUserAccount,
  createUserCategory,
  deleteLedgerTransaction,
  listUserAccounts,
  listUserCategories,
  listUserTransactions,
} from "@/services/ledger.service";
import { buildFinancialSnapshot } from "@/services/export.service";
import { getDashboardOverview } from "@/services/overview.service";

const tmpDirs: string[] = [];

async function initUser() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "finledger-ledger-"));
  tmpDirs.push(dir);
  process.env.DATA_DIR = dir;
  clearActiveVaultKey();
  closeEncryptedDb();
  const res = await signupPrimaryUser("tester", "StrongPass123");
  return res.uid;
}

afterEach(() => {
  clearActiveVaultKey();
  closeEncryptedDb();
  for (const dir of tmpDirs.splice(0)) {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

describe("Ledger Accounting & Backdated Transactions", () => {
  it("excludes transfers and savings from true expenses and adjusts balances atomically", async () => {
    const uid = await initUser();
    const db = getDb();

    const hdfc = createUserAccount(db, uid, {
      name: "HDFC Salary",
      category: "bank_checking",
      institution: "HDFC",
      currency: "INR",
      balance: 100000,
      interestRatePct: 3,
      visibility: "personal",
    });

    const sbi = createUserAccount(db, uid, {
      name: "SBI Savings",
      category: "bank_savings",
      institution: "SBI",
      currency: "INR",
      balance: 20000,
      interestRatePct: 2.7,
      visibility: "personal",
    });

    const rd = createUserAccount(db, uid, {
      name: "SBI Monthly RD",
      category: "recurring_deposit",
      institution: "SBI",
      currency: "INR",
      balance: 50000,
      interestRatePct: 6.8,
      visibility: "personal",
    });

    const nowMonth = new Date().toISOString().slice(0, 7);
    const today = `${nowMonth}-15`;

    createLedgerTransaction(db, uid, 8400, {
      entryType: "salary_credit",
      amount: 50000,
      currency: "INR",
      occurredAt: today,
      destinationAccountId: hdfc.id,
      note: "Salary",
      visibility: "personal",
    });

    createLedgerTransaction(db, uid, 8400, {
      entryType: "transfer",
      amount: 25000,
      currency: "INR",
      occurredAt: today,
      sourceAccountId: hdfc.id,
      destinationAccountId: sbi.id,
      note: "Bank transfer",
      visibility: "personal",
    });

    createLedgerTransaction(db, uid, 8400, {
      entryType: "saving",
      amount: 10000,
      currency: "INR",
      occurredAt: today,
      sourceAccountId: hdfc.id,
      destinationAccountId: rd.id,
      note: "Monthly RD",
      visibility: "personal",
    });

    const expTx = createLedgerTransaction(db, uid, 8400, {
      entryType: "expense",
      amount: 3500,
      currency: "INR",
      occurredAt: today,
      sourceAccountId: hdfc.id,
      note: "Groceries",
      visibility: "personal",
    });

    createLedgerTransaction(db, uid, 8400, {
      entryType: "expense",
      amount: 1200,
      currency: "INR",
      occurredAt: "2024-01-10",
      sourceAccountId: sbi.id,
      note: "Old historical expense",
      visibility: "personal",
    });

    const accts = listUserAccounts(db, uid);
    const byId = new Map(accts.map((a) => [a.id, a.balanceMinor]));
    expect(byId.get(hdfc.id)).toBe(11150000);
    expect(byId.get(sbi.id)).toBe(4380000);
    expect(byId.get(rd.id)).toBe(6000000);

    const overview = getDashboardOverview(db, uid, nowMonth);
    expect(overview.monthlyIncomeMinor).toBe(5000000);
    expect(overview.monthlyExpenseMinor).toBe(350000);
    expect(overview.monthlySavedMinor).toBe(1000000);

    deleteLedgerTransaction(db, uid, 8400, expTx.id);
    const afterDel = listUserAccounts(db, uid);
    expect(afterDel.find((a) => a.id === hdfc.id)?.balanceMinor).toBe(11500000);
  });

  it("includes Life Insurance & Health Insurance categories, deduplicates custom categories, and counts insurance as expense", async () => {
    const uid = await initUser();
    const db = getDb();

    const bank = createUserAccount(db, uid, {
      name: "HDFC Salary",
      category: "bank_checking",
      institution: "HDFC",
      currency: "INR",
      balance: 80000,
      interestRatePct: 3,
      visibility: "personal",
    });

    const cats = listUserCategories(db, uid);
    const lifeCat = cats.find((c) => c.name === "Life Insurance");
    const healthCat = cats.find((c) => c.name === "Health Insurance");
    expect(lifeCat).toBeDefined();
    expect(healthCat).toBeDefined();

    const custom1 = createUserCategory(db, uid, { name: "Car Insurance", kind: "expense", monthlyBudget: 0 });
    const custom2 = createUserCategory(db, uid, { name: "car insurance", kind: "expense", monthlyBudget: 0 });
    expect(custom1.id).toBe(custom2.id);

    createLedgerTransaction(db, uid, 8400, {
      entryType: "expense",
      amount: 15000,
      currency: "INR",
      occurredAt: "2026-11-10",
      sourceAccountId: bank.id,
      categoryId: lifeCat!.id,
      note: "Term life premium",
      visibility: "personal",
    });

    createLedgerTransaction(db, uid, 8400, {
      entryType: "expense",
      amount: 12000,
      currency: "INR",
      occurredAt: "2026-11-12",
      sourceAccountId: bank.id,
      categoryId: healthCat!.id,
      note: "Family floater health premium",
      visibility: "personal",
    });

    const overview = getDashboardOverview(db, uid, "2026-11");
    expect(overview.monthlyExpenseMinor).toBe(2700000);

    const snapshot = buildFinancialSnapshot(db, uid, "2026-11-01", "2026-11-30");
    expect(snapshot.expensesByCategory).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ category: "Life Insurance", amountInr: 15000 }),
        expect.objectContaining({ category: "Health Insurance", amountInr: 12000 }),
      ])
    );
  });

  it("filters transactions by accountId across both debits and credits", async () => {
    const uid = await initUser();
    const db = getDb();

    const hdfc = createUserAccount(db, uid, {
      name: "HDFC Salary",
      category: "bank_checking",
      institution: "HDFC",
      currency: "INR",
      balance: 50000,
      interestRatePct: 3,
      visibility: "personal",
    });

    const sbi = createUserAccount(db, uid, {
      name: "SBI Savings",
      category: "bank_savings",
      institution: "SBI",
      currency: "INR",
      balance: 10000,
      interestRatePct: 2.7,
      visibility: "personal",
    });

    const rd = createUserAccount(db, uid, {
      name: "SBI RD",
      category: "recurring_deposit",
      institution: "SBI",
      currency: "INR",
      balance: 0,
      interestRatePct: 6.8,
      visibility: "personal",
    });

    createLedgerTransaction(db, uid, 8400, {
      entryType: "salary_credit",
      amount: 30000,
      currency: "INR",
      occurredAt: "2026-12-01",
      destinationAccountId: hdfc.id,
      note: "Dec salary",
      visibility: "personal",
    });

    createLedgerTransaction(db, uid, 8400, {
      entryType: "transfer",
      amount: 10000,
      currency: "INR",
      occurredAt: "2026-12-02",
      sourceAccountId: hdfc.id,
      destinationAccountId: sbi.id,
      note: "To SBI",
      visibility: "personal",
    });

    createLedgerTransaction(db, uid, 8400, {
      entryType: "saving",
      amount: 5000,
      currency: "INR",
      occurredAt: "2026-12-03",
      sourceAccountId: sbi.id,
      destinationAccountId: rd.id,
      note: "RD installment",
      visibility: "personal",
    });

    const hdfcHistory = listUserTransactions(db, uid, { accountId: hdfc.id });
    expect(hdfcHistory).toHaveLength(2);
    expect(hdfcHistory.some((t) => t.destinationAccountId === hdfc.id)).toBe(true);
    expect(hdfcHistory.some((t) => t.sourceAccountId === hdfc.id)).toBe(true);

    const sbiHistory = listUserTransactions(db, uid, { accountId: sbi.id });
    expect(sbiHistory).toHaveLength(2);

    const rdHistory = listUserTransactions(db, uid, { accountId: rd.id });
    expect(rdHistory).toHaveLength(1);
    expect(rdHistory[0].destinationAccountId).toBe(rd.id);
  });
});
