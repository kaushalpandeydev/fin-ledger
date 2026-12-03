import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { closeEncryptedDb, getDb } from "@/db/client";
import { decryptSyncEnvelope, encryptSyncEnvelope } from "@/lib/core/sync-crypto";
import type { FlSyncPayload } from "@/lib/core/sync-engine";
import { clearActiveVaultKey } from "@/lib/security/crypto";
import { signupPrimaryUser } from "@/services/auth.service";
import { addHoldingContribution, createUserHolding, listUserHoldings } from "@/services/holdings.service";
import {
  createLedgerTransaction,
  createUserAccount,
  listUserAccounts,
  listUserCategories,
  listUserTransactions,
} from "@/services/ledger.service";
import {
  commitEncryptedSyncImport,
  exportEncryptedSyncFile,
  loadUserVaultSnapshot,
  previewEncryptedSyncImport,
} from "@/services/sync.service";

const tmpDirs: string[] = [];

async function initUser(userId = "sync_tester") {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "finledger-sync-"));
  tmpDirs.push(dir);
  process.env.DATA_DIR = dir;
  clearActiveVaultKey();
  closeEncryptedDb();
  const res = await signupPrimaryUser(userId, "StrongPass123");
  return res.uid;
}

afterEach(() => {
  clearActiveVaultKey();
  closeEncryptedDb();
  for (const dir of tmpDirs.splice(0)) {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

describe("Encrypted .flsync Crypto & Smart ID Merge", () => {
  it("encrypts and decrypts .flsync envelopes and rejects wrong passphrases or tampering", async () => {
    const sample = { schemaVersion: 1, hello: "finledger-test", amount: 12345 };
    const encrypted = await encryptSyncEnvelope(sample, "Passphrase!2026");

    const decrypted = await decryptSyncEnvelope<typeof sample>(encrypted, "Passphrase!2026");
    expect(decrypted).toEqual(sample);

    await expect(decryptSyncEnvelope(encrypted, "WrongPass123")).rejects.toThrow();

    const parsed = JSON.parse(encrypted);
    parsed.ciphertextBase64 = `AAAA${parsed.ciphertextBase64.slice(4)}`;
    await expect(decryptSyncEnvelope(JSON.stringify(parsed), "Passphrase!2026")).rejects.toThrow();
  });

  it("merges Phone .flsync selectively, remaps default categories, and preserves Mac weekly entries & balance math", async () => {
    const uid = await initUser("mac_master");
    const db = getDb();

    const hdfc = createUserAccount(db, uid, {
      name: "HDFC Salary",
      category: "bank_savings",
      institution: "HDFC 1234",
      currency: "INR",
      balance: 100000,
      interestRatePct: 3.5,
      visibility: "personal",
    });
    const icici = createUserAccount(db, uid, {
      name: "ICICI Bank",
      category: "bank_checking",
      institution: "ICICI",
      currency: "INR",
      balance: 50000,
      interestRatePct: 3,
      visibility: "personal",
    });

    const macCats = listUserCategories(db, uid);
    const groceriesCat = macCats.find((c) => c.name === "Groceries")!;

    const nifty = createUserHolding(db, uid, 8400, {
      assetClass: "mutual_fund",
      symbol: "NIFTY50",
      name: "Nifty 50 Index",
      platform: "Zerodha",
      currency: "INR",
      valuationMode: "amount",
      investedAmount: 10000,
      currentValue: 11000,
      units: 0,
      avgBuyPrice: 0,
      currentPrice: 0,
      vestedUnits: 0,
      unvestedUnits: 0,
      visibility: "personal",
    });

    createLedgerTransaction(db, uid, 8400, {
      entryType: "expense",
      amount: 1000,
      currency: "INR",
      occurredAt: "2026-12-01",
      sourceAccountId: hdfc.id,
      destinationAccountId: null,
      categoryId: groceriesCat.id,
      note: "Initial shared grocery run",
      visibility: "personal",
    });

    const initialSyncText = await exportEncryptedSyncFile(db, uid, "WeeklySync!2026");
    const phoneBaseline = await decryptSyncEnvelope<FlSyncPayload>(initialSyncText, "WeeklySync!2026");

    // During the week on Mac: log a Mac-only expense (2,000) and a Mac-only SIP installment (5,000)
    createLedgerTransaction(db, uid, 8400, {
      entryType: "expense",
      amount: 2000,
      currency: "INR",
      occurredAt: "2026-12-02",
      sourceAccountId: hdfc.id,
      destinationAccountId: null,
      categoryId: groceriesCat.id,
      note: "Mac-only electricity bill",
      visibility: "personal",
    });
    addHoldingContribution(db, uid, 8400, nifty.id, {
      contributionType: "sip",
      amount: 5000,
      occurredAt: "2026-12-02",
      sourceAccountId: hdfc.id,
      note: "Mac SIP",
    });

    // Meanwhile on Phone: user logs a 450 UPI expense, a 3,000 holding contribution to Nifty,
    // creates a new holding Gold Bees (2,500) + its initial contribution record, plus an unselected tx,
    // AND references a Phone-local UUID for "Groceries" category.
    const phoneGroceriesId = "phone-cat-groceries-uuid";
    const phonePayload: FlSyncPayload = {
      schemaVersion: 1,
      exportedAt: "2026-12-03T12:00:00.000Z",
      sourceDevice: "phone-pwa",
      userProfile: phoneBaseline.userProfile,
      data: {
        ...phoneBaseline.data,
        categories: [
          ...phoneBaseline.data.categories,
          {
            id: phoneGroceriesId,
            ownerId: uid,
            name: "Groceries",
            kind: "expense",
            monthlyBudgetMinor: 1200000,
          },
        ],
        holdings: [
          ...phoneBaseline.data.holdings,
          {
            id: "holding-gold-phone",
            ownerId: uid,
            visibility: "personal",
            assetClass: "etf",
            symbol: "GOLDBEES",
            name: "Gold Bees",
            platform: "Zerodha",
            currency: "INR",
            valuationMode: "amount",
            investedAmountMinor: 250000,
            currentValueMinor: 260000,
            unitsMicro: 0,
            avgBuyPriceMinor: 0,
            currentPriceMinor: 0,
            vestedUnitsMicro: 0,
            unvestedUnitsMicro: 0,
            linkedAccountId: null,
            lastPricedAt: "2026-12-03T11:00:00.000Z",
            updatedAt: "2026-12-03T11:00:00.000Z",
          },
        ],
        transactions: [
          ...phoneBaseline.data.transactions,
          {
            id: "tx-phone-upi-450",
            ownerId: uid,
            visibility: "personal",
            entryType: "expense",
            amountMinor: 45000,
            currency: "INR",
            occurredAt: "2026-12-03",
            sourceAccountId: hdfc.id,
            destinationAccountId: null,
            categoryId: phoneGroceriesId,
            note: "Swiggy UPI from Phone",
            createdAt: "2026-12-03T09:00:00.000Z",
          },
          {
            id: "tx-phone-unwanted-999",
            ownerId: uid,
            visibility: "personal",
            entryType: "expense",
            amountMinor: 99900,
            currency: "INR",
            occurredAt: "2026-12-03",
            sourceAccountId: icici.id,
            destinationAccountId: null,
            categoryId: groceriesCat.id,
            note: "Unchecked test tx",
            createdAt: "2026-12-03T09:30:00.000Z",
          },
          {
            id: "tx-phone-nifty-contrib",
            ownerId: uid,
            visibility: "personal",
            entryType: "saving",
            amountMinor: 300000,
            currency: "INR",
            occurredAt: "2026-12-03",
            sourceAccountId: hdfc.id,
            destinationAccountId: null,
            categoryId: null,
            note: "Phone Nifty Lumpsum",
            createdAt: "2026-12-03T10:00:00.000Z",
          },
          {
            id: "tx-phone-gold-init",
            ownerId: uid,
            visibility: "personal",
            entryType: "saving",
            amountMinor: 250000,
            currency: "INR",
            occurredAt: "2026-12-03",
            sourceAccountId: hdfc.id,
            destinationAccountId: null,
            categoryId: null,
            note: "Gold Bees Init",
            createdAt: "2026-12-03T10:30:00.000Z",
          },
        ],
        contributions: [
          ...phoneBaseline.data.contributions,
          {
            id: "contrib-phone-nifty",
            ownerId: uid,
            holdingId: nifty.id,
            contributionType: "lumpsum",
            amountMinor: 300000,
            currency: "INR",
            occurredAt: "2026-12-03",
            sourceAccountId: hdfc.id,
            transactionId: "tx-phone-nifty-contrib",
            note: "Phone Nifty Lumpsum",
            createdAt: "2026-12-03T10:00:00.000Z",
          },
          {
            id: "contrib-phone-gold",
            ownerId: uid,
            holdingId: "holding-gold-phone",
            contributionType: "lumpsum",
            amountMinor: 250000,
            currency: "INR",
            occurredAt: "2026-12-03",
            sourceAccountId: hdfc.id,
            transactionId: "tx-phone-gold-init",
            note: "Gold Bees Init",
            createdAt: "2026-12-03T10:30:00.000Z",
          },
        ],
      },
    };

    const phoneEncrypted = await encryptSyncEnvelope(phonePayload, "WeeklySync!2026");
    const preview = await previewEncryptedSyncImport(db, uid, phoneEncrypted, "WeeklySync!2026");

    expect(preview.categoryRemap[phoneGroceriesId]).toBe(groceriesCat.id);
    expect(preview.items.find((i) => i.key === `category:${phoneGroceriesId}`)?.action).toBe("skip");

    // Current Mac balance before commit: 100,000 - 1,000 - 2,000 - 5,000 = 92,000 INR (9,200,000 minor)
    // Phone tx delta: -450 -3,000 -2,500 = -5,950 INR (-595,000 minor)
    const hdfcImpact = preview.balanceImpacts.find((b) => b.accountId === hdfc.id)!;
    expect(hdfcImpact.currentBalanceMinor).toBe(9200000);
    expect(hdfcImpact.deltaMinor).toBe(-595000);
    expect(hdfcImpact.projectedBalanceMinor).toBe(8605000);

    const keysToCommit = preview.items
      .filter((i) => i.action !== "skip" && i.key !== "transaction:tx-phone-unwanted-999")
      .map((i) => i.key);

    await commitEncryptedSyncImport(db, uid, phoneEncrypted, "WeeklySync!2026", keysToCommit);

    const accountsAfter = listUserAccounts(db, uid);
    const hdfcAfter = accountsAfter.find((a) => a.id === hdfc.id)!;
    const iciciAfter = accountsAfter.find((a) => a.id === icici.id)!;
    expect(hdfcAfter.balanceMinor).toBe(8605000);
    expect(iciciAfter.balanceMinor).toBe(5000000);

    const txsAfter = listUserTransactions(db, uid, {});
    expect(txsAfter.some((t) => t.id === "tx-phone-unwanted-999")).toBe(false);
    const phoneUpiTx = txsAfter.find((t) => t.id === "tx-phone-upi-450")!;
    expect(phoneUpiTx.categoryId).toBe(groceriesCat.id);
    expect(txsAfter.some((t) => t.note === "Mac-only electricity bill")).toBe(true);

    const holdingsAfter = listUserHoldings(db, uid, 8400);
    const niftyAfter = holdingsAfter.find((h) => h.id === nifty.id)!;
    const goldAfter = holdingsAfter.find((h) => h.id === "holding-gold-phone")!;
    expect(niftyAfter.costInrMinor).toBe(1800000);
    expect(goldAfter.costInrMinor).toBe(250000);

    const snap = loadUserVaultSnapshot(db, uid);
    expect(snap.store.categories.filter((c) => c.name === "Groceries")).toHaveLength(1);
  });
});
