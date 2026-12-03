import type { VaultStoreSnapshot } from "@/lib/core/accounting";
import { decryptSyncEnvelope, encryptSyncEnvelope } from "@/lib/core/sync-crypto";

export type LocalUserProfile = {
  uid: string;
  userId: string;
  primaryCurrency: "INR" | "USD";
  usdInrRateMinor: number;
  sharing: {
    shareMode: "full" | "partial" | "revoked";
    permissions: Record<string, string>;
    status: string;
  };
};

export type LocalVaultState = {
  profile: LocalUserProfile;
  store: VaultStoreSnapshot;
};

type VaultMetaRecord = {
  userId: string;
  wrappedByPassword: string;
  wrappedByRecovery: string;
};

const DB_NAME = "finledger_pwa_v1";
const STORE_NAME = "vault";
const META_KEY = "meta";
const BLOB_KEY = "blob";

let memVaultKey: string | null = null;
let memState: LocalVaultState | null = null;
let hiddenTimer: ReturnType<typeof setTimeout> | null = null;
let idleTimer: ReturnType<typeof setTimeout> | null = null;
let autoLockBound = false;

function openIdb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, 1);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(STORE_NAME)) {
        db.createObjectStore(STORE_NAME);
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error || new Error("IndexedDB unavailable"));
  });
}

async function idbGet<T>(key: string): Promise<T | null> {
  const db = await openIdb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE_NAME, "readonly");
    const req = tx.objectStore(STORE_NAME).get(key);
    req.onsuccess = () => resolve((req.result as T) ?? null);
    req.onerror = () => reject(req.error);
  });
}

async function idbSet<T>(key: string, value: T): Promise<void> {
  const db = await openIdb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE_NAME, "readwrite");
    const req = tx.objectStore(STORE_NAME).put(value, key);
    req.onsuccess = () => resolve();
    req.onerror = () => reject(req.error);
  });
}

export function generateLocalRecoveryKey(): string {
  const alphabet = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
  const bytes = globalThis.crypto.getRandomValues(new Uint8Array(24));
  let raw = "";
  for (let i = 0; i < 24; i++) {
    raw += alphabet[bytes[i] % alphabet.length];
  }
  return raw.match(/.{1,4}/g)?.join("-") ?? raw;
}

function generateVaultSecret(): string {
  const bytes = globalThis.crypto.getRandomValues(new Uint8Array(32));
  return Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("");
}

export async function hasLocalVaultSetup(): Promise<boolean> {
  if (typeof indexedDB === "undefined") return false;
  const meta = await idbGet<VaultMetaRecord>(META_KEY);
  return Boolean(meta?.userId);
}

export function isLocalVaultUnlocked(): boolean {
  return Boolean(memVaultKey && memState);
}

export function getUnlockedLocalState(): LocalVaultState {
  if (!memVaultKey || !memState) {
    throw Object.assign(new Error("Session locked or expired"), { status: 423 });
  }
  return memState;
}

export async function saveLocalState(next: LocalVaultState): Promise<void> {
  if (!memVaultKey) {
    throw Object.assign(new Error("Vault is locked"), { status: 423 });
  }
  const encryptedBlob = await encryptSyncEnvelope(next, memVaultKey);
  await idbSet(BLOB_KEY, encryptedBlob);
  memState = next;
}

export function lockLocalVault(): void {
  memVaultKey = null;
  memState = null;
}

export async function createLocalVault(
  userId: string,
  password: string,
  initialState: LocalVaultState
): Promise<{ recoveryKey: string }> {
  const existing = await idbGet<VaultMetaRecord>(META_KEY);
  if (existing) {
    throw Object.assign(new Error("Local vault already exists. Please sign in."), { status: 409 });
  }

  const vaultKey = generateVaultSecret();
  const recoveryKey = generateLocalRecoveryKey();
  const wrappedByPassword = await encryptSyncEnvelope({ vaultKey }, password);
  const wrappedByRecovery = await encryptSyncEnvelope({ vaultKey }, recoveryKey);
  const encryptedBlob = await encryptSyncEnvelope(initialState, vaultKey);

  await idbSet(META_KEY, {
    userId,
    wrappedByPassword,
    wrappedByRecovery,
  } satisfies VaultMetaRecord);
  await idbSet(BLOB_KEY, encryptedBlob);

  memVaultKey = vaultKey;
  memState = initialState;
  return { recoveryKey };
}

export async function unlockLocalVault(userId: string, password: string): Promise<LocalVaultState> {
  const meta = await idbGet<VaultMetaRecord>(META_KEY);
  if (!meta || meta.userId !== userId) {
    throw Object.assign(new Error("Invalid credentials"), { status: 401 });
  }

  let vaultKey = "";
  try {
    const unwrapped = await decryptSyncEnvelope<{ vaultKey: string }>(meta.wrappedByPassword, password);
    vaultKey = unwrapped.vaultKey;
  } catch {
    throw Object.assign(new Error("Invalid credentials"), { status: 401 });
  }

  const blob = await idbGet<string>(BLOB_KEY);
  if (!blob) {
    throw Object.assign(new Error("Vault data missing"), { status: 500 });
  }

  const state = await decryptSyncEnvelope<LocalVaultState>(blob, vaultKey);
  memVaultKey = vaultKey;
  memState = state;
  return state;
}

export async function recoverLocalVault(
  userId: string,
  recoveryKey: string,
  newPassword: string
): Promise<LocalVaultState> {
  const meta = await idbGet<VaultMetaRecord>(META_KEY);
  if (!meta || meta.userId !== userId) {
    throw Object.assign(new Error("Invalid recovery credentials"), { status: 401 });
  }

  let vaultKey = "";
  try {
    const unwrapped = await decryptSyncEnvelope<{ vaultKey: string }>(
      meta.wrappedByRecovery,
      recoveryKey.trim().toUpperCase()
    );
    vaultKey = unwrapped.vaultKey;
  } catch {
    throw Object.assign(new Error("Invalid recovery credentials"), { status: 401 });
  }

  const blob = await idbGet<string>(BLOB_KEY);
  if (!blob) {
    throw Object.assign(new Error("Vault data missing"), { status: 500 });
  }

  const state = await decryptSyncEnvelope<LocalVaultState>(blob, vaultKey);
  const wrappedByPassword = await encryptSyncEnvelope({ vaultKey }, newPassword);
  await idbSet(META_KEY, { ...meta, wrappedByPassword });

  memVaultKey = vaultKey;
  memState = state;
  return state;
}

export function bindPwaAutoLock(onLocked: () => void): () => void {
  if (typeof document === "undefined" || autoLockBound) return () => {};
  autoLockBound = true;

  const resetIdle = () => {
    if (idleTimer) clearTimeout(idleTimer);
    if (!isLocalVaultUnlocked()) return;
    idleTimer = setTimeout(() => {
      if (isLocalVaultUnlocked()) {
        lockLocalVault();
        onLocked();
      }
    }, 5 * 60 * 1000);
  };

  const onVis = () => {
    if (document.visibilityState === "hidden") {
      if (hiddenTimer) clearTimeout(hiddenTimer);
      hiddenTimer = setTimeout(() => {
        if (isLocalVaultUnlocked()) {
          lockLocalVault();
          onLocked();
        }
      }, 60 * 1000);
    } else {
      if (hiddenTimer) clearTimeout(hiddenTimer);
      resetIdle();
    }
  };

  document.addEventListener("visibilitychange", onVis);
  window.addEventListener("pointerdown", resetIdle, { passive: true });
  window.addEventListener("keydown", resetIdle, { passive: true });
  resetIdle();

  return () => {
    autoLockBound = false;
    if (hiddenTimer) clearTimeout(hiddenTimer);
    if (idleTimer) clearTimeout(idleTimer);
    document.removeEventListener("visibilitychange", onVis);
    window.removeEventListener("pointerdown", resetIdle);
    window.removeEventListener("keydown", resetIdle);
  };
}
