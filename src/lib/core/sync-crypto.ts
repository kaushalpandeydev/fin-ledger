export type EncryptedSyncEnvelope = {
  version: 1;
  kdf: "PBKDF2-SHA256";
  iterations: number;
  saltBase64: string;
  ivBase64: string;
  ciphertextBase64: string;
};

const KDF_ITERATIONS = 300_000;

function toBase64(bytes: Uint8Array): string {
  let binary = "";
  const chunkSize = 0x8000;
  for (let i = 0; i < bytes.length; i += chunkSize) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunkSize));
  }
  return btoa(binary);
}

function fromBase64(b64: string): Uint8Array {
  const binary = atob(b64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes;
}

async function deriveAesKey(passphrase: string, salt: Uint8Array, iterations: number): Promise<CryptoKey> {
  const subtle = globalThis.crypto.subtle;
  const enc = new TextEncoder();
  const baseKey = await subtle.importKey("raw", enc.encode(passphrase), "PBKDF2", false, ["deriveKey"]);
  return subtle.deriveKey(
    {
      name: "PBKDF2",
      salt: salt as BufferSource,
      iterations,
      hash: "SHA-256",
    },
    baseKey,
    { name: "AES-GCM", length: 256 },
    false,
    ["encrypt", "decrypt"]
  );
}

export async function encryptSyncEnvelope<T>(payload: T, passphrase: string): Promise<string> {
  if (!passphrase || passphrase.length < 4) {
    throw new Error("Sync passphrase must be at least 4 characters");
  }
  const salt = globalThis.crypto.getRandomValues(new Uint8Array(16));
  const iv = globalThis.crypto.getRandomValues(new Uint8Array(12));
  const key = await deriveAesKey(passphrase, salt, KDF_ITERATIONS);
  const plaintext = new TextEncoder().encode(JSON.stringify(payload));
  const encryptedBuf = await globalThis.crypto.subtle.encrypt(
    { name: "AES-GCM", iv: iv as BufferSource },
    key,
    plaintext as BufferSource
  );

  const envelope: EncryptedSyncEnvelope = {
    version: 1,
    kdf: "PBKDF2-SHA256",
    iterations: KDF_ITERATIONS,
    saltBase64: toBase64(salt),
    ivBase64: toBase64(iv),
    ciphertextBase64: toBase64(new Uint8Array(encryptedBuf)),
  };
  return JSON.stringify(envelope);
}

export async function decryptSyncEnvelope<T>(rawEnvelope: string, passphrase: string): Promise<T> {
  let parsed: EncryptedSyncEnvelope;
  try {
    parsed = JSON.parse(rawEnvelope) as EncryptedSyncEnvelope;
  } catch {
    throw new Error("Invalid sync file format");
  }

  if (
    parsed?.version !== 1 ||
    parsed.kdf !== "PBKDF2-SHA256" ||
    !parsed.saltBase64 ||
    !parsed.ivBase64 ||
    !parsed.ciphertextBase64 ||
    typeof parsed.iterations !== "number"
  ) {
    throw new Error("Unsupported sync file format");
  }

  const salt = fromBase64(parsed.saltBase64);
  const iv = fromBase64(parsed.ivBase64);
  const ciphertext = fromBase64(parsed.ciphertextBase64);
  const key = await deriveAesKey(passphrase, salt, parsed.iterations);

  try {
    const decrypted = await globalThis.crypto.subtle.decrypt(
      { name: "AES-GCM", iv: iv as BufferSource },
      key,
      ciphertext as BufferSource
    );
    const jsonText = new TextDecoder().decode(new Uint8Array(decrypted));
    return JSON.parse(jsonText) as T;
  } catch {
    throw new Error("Wrong passphrase or corrupted sync file");
  }
}
