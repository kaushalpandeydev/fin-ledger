import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { closeEncryptedDb, getDb } from "@/db/client";
import { clearActiveVaultKey } from "@/lib/security/crypto";
import { signupPrimaryUser } from "@/services/auth.service";
import {
  addHoldingContribution,
  createUserHolding,
  deleteHoldingContribution,
  deleteUserHolding,
  listHoldingContributions,
  listUserHoldings,
  updateUserHolding,
} from "@/services/holdings.service";
import { createUserAccount, listUserAccounts, listUserTransactions } from "@/services/ledger.service";
import { getDashboardOverview } from "@/services/overview.service";

const tmpDirs: string[] = [];

async function initUser() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "finledger-holdings-"));
  tmpDirs.push(dir);
  process.env.DATA_DIR = dir;
  clearActiveVaultKey();
  closeEncryptedDb();
  const res = await signupPrimaryUser("inv_tester", "StrongPass123");
  return res.uid;
}

afterEach(() => {
  clearActiveVaultKey();
  closeEncryptedDb();
  for (const dir of tmpDirs.splice(0)) {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

describe("Simplified Holdings & SIP / Lumpsum Installments", () => {
  it("creates amount-based holdings with optional market price, updates P&L inline, and tracks installments", async () => {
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

    const created = createUserHolding(db, uid, 8400, {
      assetClass: "mutual_fund",
      symbol: "",
      name: "MF 1",
      platform: "Zerodha",
      currency: "INR",
      valuationMode: "amount",
      investedAmount: 100000,
      currentValue: null,
      units: 0,
      avgBuyPrice: 0,
      currentPrice: 0,
      vestedUnits: 0,
      unvestedUnits: 0,
      visibility: "personal",
    });

    let list = listUserHoldings(db, uid, 8400);
    expect(list).toHaveLength(1);
    expect(list[0].costInrMinor).toBe(10000000);
    expect(list[0].currentInrMinor).toBeNull();
    expect(list[0].pnlInrMinor).toBeNull();
    expect(list[0].effectiveInrMinor).toBe(10000000);

    updateUserHolding(db, uid, created.id, { currentValue: 118000 });
    list = listUserHoldings(db, uid, 8400);
    expect(list[0].currentInrMinor).toBe(11800000);
    expect(list[0].pnlInrMinor).toBe(1800000);
    expect(list[0].pnlPct).toBe(18);

    const month = new Date().toISOString().slice(0, 7);
    const sip = addHoldingContribution(db, uid, 8400, created.id, {
      contributionType: "sip",
      amount: 10000,
      occurredAt: `${month}-05`,
      sourceAccountId: bank.id,
      note: "Monthly SIP",
    });

    list = listUserHoldings(db, uid, 8400);
    expect(list[0].costInrMinor).toBe(11000000);
    expect(list[0].currentInrMinor).toBe(12800000);
    expect(list[0].pnlInrMinor).toBe(1800000);

    let accts = listUserAccounts(db, uid);
    expect(accts.find((a) => a.id === bank.id)?.balanceMinor).toBe(9000000);

    const overview = getDashboardOverview(db, uid, month);
    expect(overview.monthlyExpenseMinor).toBe(0);
    expect(overview.monthlySavedMinor).toBe(1000000);

    expect(listHoldingContributions(db, uid, created.id)).toHaveLength(1);

    deleteHoldingContribution(db, uid, 8400, sip.id);
    list = listUserHoldings(db, uid, 8400);
    expect(list[0].costInrMinor).toBe(10000000);
    expect(list[0].currentInrMinor).toBe(11800000);

    accts = listUserAccounts(db, uid);
    expect(accts.find((a) => a.id === bank.id)?.balanceMinor).toBe(10000000);

    updateUserHolding(db, uid, created.id, { currentValue: null });
    list = listUserHoldings(db, uid, 8400);
    expect(list[0].currentInrMinor).toBeNull();
    expect(list[0].pnlInrMinor).toBeNull();

    const newWithBank = createUserHolding(db, uid, 8400, {
      assetClass: "indian_stock",
      symbol: "TCS",
      name: "Tata Consultancy Services",
      platform: "Zerodha",
      currency: "INR",
      valuationMode: "amount",
      investedAmount: 25000,
      currentValue: null,
      sourceAccountId: bank.id,
      occurredAt: `${month}-10`,
      units: 0,
      avgBuyPrice: 0,
      currentPrice: 0,
      vestedUnits: 0,
      unvestedUnits: 0,
      visibility: "personal",
    });

    accts = listUserAccounts(db, uid);
    expect(accts.find((a) => a.id === bank.id)?.balanceMinor).toBe(7500000);
    expect(listHoldingContributions(db, uid, newWithBank.id)).toHaveLength(1);
    expect(listUserTransactions(db, uid, { accountId: bank.id })).toHaveLength(1);

    deleteUserHolding(db, uid, 8400, newWithBank.id);
    accts = listUserAccounts(db, uid);
    expect(accts.find((a) => a.id === bank.id)?.balanceMinor).toBe(10000000);
    expect(listUserTransactions(db, uid, { accountId: bank.id })).toHaveLength(0);
  });
});
