import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { closeEncryptedDb, getDb } from "@/db/client";
import { clearActiveVaultKey } from "@/lib/security/crypto";
import { signupPrimaryUser } from "@/services/auth.service";
import { createUserGoal, listGoalsWithProgress } from "@/services/goals.service";
import { createUserHolding } from "@/services/holdings.service";
import { createUserAccount } from "@/services/ledger.service";
import { buildFinancialSnapshot, snapshotToCsv, snapshotToPdfBytes } from "@/services/export.service";

const tmpDirs: string[] = [];

async function initUser() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "finledger-goals-"));
  tmpDirs.push(dir);
  process.env.DATA_DIR = dir;
  clearActiveVaultKey();
  closeEncryptedDb();
  const res = await signupPrimaryUser("goal_tester", "StrongPass123");
  return res.uid;
}

afterEach(() => {
  clearActiveVaultKey();
  closeEncryptedDb();
  for (const dir of tmpDirs.splice(0)) {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

describe("Multi-Account Goals & Export Snapshot", () => {
  it("tracks multi-account goals, prevents >100% allocation, and generates PDF/CSV/JSON", async () => {
    const uid = await initUser();
    const db = getDb();

    const fd = createUserAccount(db, uid, {
      name: "HDFC FD",
      category: "fixed_deposit",
      institution: "HDFC",
      currency: "INR",
      balance: 250000,
      interestRatePct: 7.2,
      visibility: "personal",
    });

    const rd = createUserAccount(db, uid, {
      name: "SBI RD",
      category: "recurring_deposit",
      institution: "SBI",
      currency: "INR",
      balance: 150000,
      interestRatePct: 6.8,
      visibility: "personal",
    });

    const rsu = createUserHolding(db, uid, 8400, {
      assetClass: "company_rsu",
      symbol: "ACME",
      name: "ACME Corp RSUs",
      platform: "E*TRADE",
      currency: "USD",
      valuationMode: "units",
      units: 20,
      vestedUnits: 10,
      unvestedUnits: 10,
      avgBuyPrice: 80,
      currentPrice: 100,
      visibility: "personal",
    });

    createUserGoal(db, uid, {
      name: "Emergency Fund",
      targetAmount: 600000,
      currency: "INR",
      targetDate: "2027-12-31",
      category: "Safety Net",
      links: [
        { targetType: "account", accountId: fd.id, allocationPct: 100 },
        { targetType: "account", accountId: rd.id, allocationPct: 60 },
        { targetType: "holding", holdingId: rsu.id, allocationPct: 50 },
      ],
      visibility: "personal",
    });

    const list = listGoalsWithProgress(db, uid, 8400);
    expect(list).toHaveLength(1);
    expect(list[0].currentInrMinor).toBe(38200000);

    expect(() =>
      createUserGoal(db, uid, {
        name: "Overlapping Goal",
        targetAmount: 100000,
        currency: "INR",
        targetDate: "2027-12-31",
        category: "General",
        links: [{ targetType: "account", accountId: rd.id, allocationPct: 50 }],
        visibility: "personal",
      })
    ).toThrow(/exceeds 100%/);

    const snapshot = buildFinancialSnapshot(db, uid, "2026-01-01", "2026-12-31");
    expect(snapshot.schemaVersion).toBe("1.0");
    expect(snapshot.accountsAndSavings).toHaveLength(2);
    expect(snapshot.investments).toHaveLength(1);
    expect(snapshot.goals).toHaveLength(1);

    const csv = snapshotToCsv(snapshot);
    expect(csv).toContain("HDFC FD");
    expect(csv).toContain("Emergency Fund");

    const pdf = await snapshotToPdfBytes(snapshot);
    expect(pdf.byteLength).toBeGreaterThan(500);
    expect(Buffer.from(pdf.subarray(0, 4)).toString("utf8")).toBe("%PDF");
  });
});
