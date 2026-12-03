import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";

export type WrappedKeyEntry = {
  id: string;
  saltHex: string;
  ivHex: string;
  authTagHex: string;
  ciphertextHex: string;
};

type KeyringFile = {
  version: 1;
  entries: WrappedKeyEntry[];
};

const globalStore = globalThis as typeof globalThis & {
  __finledgerVaultKey?: string;
};

export function getDataDir(): string {
  const dir = process.env.DATA_DIR || path.join(process.cwd(), "data");
  if (!fs.existsSync(dir)) {
    fs.mkdirSync(dir, { recursive: true, mode: 0o700 });
  }
  return dir;
}

export function getKeyringPath(): string {
  return path.join(getDataDir(), "keyring.json");
}

export function getDbPath(): string {
  return path.join(getDataDir(), "finledger.db");
}

function deriveKek(secret: string, salt: Buffer): Buffer {
  return crypto.scryptSync(secret, salt, 32, {
    N: 32768,
    r: 8,
    p: 1,
    maxmem: 64 * 1024 * 1024,
  });
}

export function wrapVaultKey(id: string, vaultKeyHex: string, secret: string): WrappedKeyEntry {
  const salt = crypto.randomBytes(16);
  const iv = crypto.randomBytes(12);
  const kek = deriveKek(secret, salt);
  const cipher = crypto.createCipheriv("aes-256-gcm", kek, iv);
  const encrypted = Buffer.concat([cipher.update(Buffer.from(vaultKeyHex, "hex")), cipher.final()]);
  const authTag = cipher.getAuthTag();
  return {
    id,
    saltHex: salt.toString("hex"),
    ivHex: iv.toString("hex"),
    authTagHex: authTag.toString("hex"),
    ciphertextHex: encrypted.toString("hex"),
  };
}

export function unwrapVaultKey(entry: WrappedKeyEntry, secret: string): string | null {
  try {
    const salt = Buffer.from(entry.saltHex, "hex");
    const iv = Buffer.from(entry.ivHex, "hex");
    const authTag = Buffer.from(entry.authTagHex, "hex");
    const ciphertext = Buffer.from(entry.ciphertextHex, "hex");
    const kek = deriveKek(secret, salt);
    const decipher = crypto.createDecipheriv("aes-256-gcm", kek, iv);
    decipher.setAuthTag(authTag);
    const decrypted = Buffer.concat([decipher.update(ciphertext), decipher.final()]);
    return decrypted.toString("hex");
  } catch {
    return null;
  }
}

export function generateVaultKeyHex(): string {
  return crypto.randomBytes(32).toString("hex");
}

export function generateRecoveryKey(): string {
  const alphabet = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
  const bytes = crypto.randomBytes(24);
  let raw = "";
  for (let i = 0; i < 24; i++) {
    raw += alphabet[bytes[i] % alphabet.length];
  }
  return raw.match(/.{1,4}/g)?.join("-") ?? raw;
}

export function readKeyring(): KeyringFile | null {
  const filePath = getKeyringPath();
  if (!fs.existsSync(filePath)) return null;
  const parsed = JSON.parse(fs.readFileSync(filePath, "utf8")) as KeyringFile;
  return parsed;
}

export function writeKeyring(keyring: KeyringFile): void {
  const filePath = getKeyringPath();
  fs.writeFileSync(filePath, JSON.stringify(keyring, null, 2), { mode: 0o600 });
}

export function upsertKeyringEntry(entry: WrappedKeyEntry): void {
  const current = readKeyring() ?? { version: 1 as const, entries: [] };
  const idx = current.entries.findIndex((e) => e.id === entry.id);
  if (idx >= 0) {
    current.entries[idx] = entry;
  } else {
    current.entries.push(entry);
  }
  writeKeyring(current);
}

export function findKeyringEntry(id: string): WrappedKeyEntry | undefined {
  return readKeyring()?.entries.find((e) => e.id === id);
}

export function setActiveVaultKey(vaultKeyHex: string): void {
  globalStore.__finledgerVaultKey = vaultKeyHex;
}

export function getActiveVaultKey(): string | null {
  return globalStore.__finledgerVaultKey ?? null;
}

export function clearActiveVaultKey(): void {
  delete globalStore.__finledgerVaultKey;
}
