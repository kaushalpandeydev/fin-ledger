import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import Database from "better-sqlite3";
import { afterEach, describe, expect, it } from "vitest";
import { closeEncryptedDb } from "@/db/client";
import {
  clearActiveVaultKey,
  findKeyringEntry,
  generateRecoveryKey,
  generateVaultKeyHex,
  unwrapVaultKey,
  upsertKeyringEntry,
  wrapVaultKey,
} from "@/lib/security/crypto";
import { recoverUserPassword, signinUser, signupPrimaryUser } from "@/services/auth.service";

const tmpDirs: string[] = [];

function setupTempDataDir() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "finledger-crypto-"));
  tmpDirs.push(dir);
  process.env.DATA_DIR = dir;
  clearActiveVaultKey();
  closeEncryptedDb();
  return dir;
}

afterEach(() => {
  clearActiveVaultKey();
  closeEncryptedDb();
  for (const dir of tmpDirs.splice(0)) {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

describe("Encryption & Key-Wrapping", () => {
  it("wraps and unwraps vault key with password and recovery key", () => {
    setupTempDataDir();
    const vaultKey = generateVaultKeyHex();
    const recovery = generateRecoveryKey();

    upsertKeyringEntry(wrapVaultKey("alice", vaultKey, "strong-pass-123"));
    upsertKeyringEntry(wrapVaultKey("recovery:alice", vaultKey, recovery));

    const userEntry = findKeyringEntry("alice");
    const recEntry = findKeyringEntry("recovery:alice");
    expect(userEntry).toBeDefined();
    expect(recEntry).toBeDefined();

    expect(unwrapVaultKey(userEntry!, "wrong-pass")).toBeNull();
    expect(unwrapVaultKey(userEntry!, "strong-pass-123")).toBe(vaultKey);
    expect(unwrapVaultKey(recEntry!, recovery)).toBe(vaultKey);
  });

  it("encrypts sqlite db file on disk so wrong key or plain read fails", async () => {
    const dir = setupTempDataDir();
    const { recoveryKey } = await signupPrimaryUser("kaushal_01", "MySecretPass99");
    expect(recoveryKey).toMatch(/^[A-Z2-9]{4}(-[A-Z2-9]{4}){5}$/);

    const dbPath = path.join(dir, "finledger.db");
    const header = fs.readFileSync(dbPath).subarray(0, 16).toString("utf8");
    expect(header).not.toContain("SQLite format 3");

    closeEncryptedDb();
    clearActiveVaultKey();

    expect(() => {
      const bad = new Database(dbPath);
      bad.pragma("key='0000000000000000000000000000000000000000000000000000000000000000'");
      bad.prepare("SELECT count(*) FROM users").get();
    }).toThrow();

    const signedIn = await signinUser("kaushal_01", "MySecretPass99");
    expect(signedIn.userId).toBe("kaushal_01");

    await recoverUserPassword("kaushal_01", recoveryKey, "NewSecretPass88");
    clearActiveVaultKey();
    closeEncryptedDb();

    await expect(signinUser("kaushal_01", "MySecretPass99")).rejects.toThrow();
    const recoveredSignIn = await signinUser("kaushal_01", "NewSecretPass88");
    expect(recoveredSignIn.userId).toBe("kaushal_01");
  });
});
