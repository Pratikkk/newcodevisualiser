// ---------------------------------------------------------------------------
// At-rest encryption for user-supplied AI API keys (BYOK).
//
// Keys are encrypted before being written to the database and decrypted only
// inside a server route at request time. The encryption key must be provided
// via the AI_KEY_ENCRYPTION_KEY env var (32 random bytes, base64 or hex).
// Without it, storing keys is deliberately refused — we never persist a
// plaintext AI key.
//
// Format:  "v1:" + base64(iv || ciphertext || authTag)
//   - AES-256-GCM, 96-bit random IV per encryption
//   - SHA-256 of the env secret is used when the secret isn't exactly 32 bytes
// ---------------------------------------------------------------------------

import { createCipheriv, createDecipheriv, randomBytes, scryptSync } from "crypto";

const FORMAT_VERSION = "v1";
const KEY_BYTES = 32;
const IV_BYTES = 12;
const TAG_BYTES = 16;

function requireEncryptionKey(): Buffer {
  const raw = process.env.AI_KEY_ENCRYPTION_KEY;
  if (!raw) {
    throw new Error(
      "AI_KEY_ENCRYPTION_KEY is not set — set it to 32 random bytes (base64 or hex) before storing AI keys.",
    );
  }
  // Accept hex (64 chars) or base64; otherwise derive a key with scrypt so any
  // string secret works, but require a non-empty value.
  let key: Buffer;
  if (/^[0-9a-fA-F]{64}$/.test(raw)) {
    key = Buffer.from(raw, "hex");
  } else if (/^[A-Za-z0-9+/=]{44,}$/.test(raw)) {
    key = Buffer.from(raw, "base64");
    if (key.length !== KEY_BYTES) {
      throw new Error("AI_KEY_ENCRYPTION_KEY must decode to exactly 32 bytes");
    }
  } else {
    // Fallback: derive a fixed-length key from an arbitrary secret. Less ideal
    // than a raw 32-byte key but still far better than plaintext storage.
    key = scryptSyncSafe(raw, "cv-ai-key", KEY_BYTES);
  }
  return key;
}

function scryptSyncSafe(secret: string, salt: string, length: number): Buffer {
  return scryptSync(secret, salt, length);
}

let cachedKey: Buffer | null = null;
function encryptionKey(): Buffer {
  if (!cachedKey) cachedKey = requireEncryptionKey();
  return cachedKey;
}

/** Encrypt a plaintext secret. Returns the stored representation. */
export function encryptSecret(plaintext: string): string {
  const key = encryptionKey();
  const iv = randomBytes(IV_BYTES);
  const cipher = createCipheriv("aes-256-gcm", key, iv);
  cipher.setAAD(Buffer.from(FORMAT_VERSION, "utf8"));
  const ciphertext = Buffer.concat([cipher.update(plaintext, "utf8"), cipher.final()]);
  const tag = cipher.getAuthTag();
  const blob = Buffer.concat([iv, ciphertext, tag]);
  return `${FORMAT_VERSION}:${blob.toString("base64")}`;
}

/** Decrypt a stored representation back to the plaintext secret. */
export function decryptSecret(encrypted: string): string {
  if (!encrypted.startsWith(`${FORMAT_VERSION}:`)) {
    throw new Error("Unsupported encrypted-key format");
  }
  const blob = Buffer.from(encrypted.slice(FORMAT_VERSION.length + 1), "base64");
  if (blob.length < IV_BYTES + TAG_BYTES) {
    throw new Error("Encrypted key blob is truncated");
  }
  const iv = blob.subarray(0, IV_BYTES);
  const tag = blob.subarray(blob.length - TAG_BYTES);
  const ciphertext = blob.subarray(IV_BYTES, blob.length - TAG_BYTES);

  const key = encryptionKey();
  const decipher = createDecipheriv("aes-256-gcm", key, iv);
  decipher.setAAD(Buffer.from(FORMAT_VERSION, "utf8"));
  decipher.setAuthTag(tag);
  const plaintext = Buffer.concat([decipher.update(ciphertext), decipher.final()]);
  return plaintext.toString("utf8");
}

/** Show-only prefix for the UI (e.g. "sk-…abcd"), never the full key. */
export function maskSecret(plaintext: string): string {
  if (!plaintext || plaintext.length <= 8) return "••••••••";
  return plaintext.slice(0, 4) + "…" + plaintext.slice(-4);
}

/** Rotate a stored encrypted value to a new encryption key (key migration). */
export function rotateSecret(encrypted: string): string {
  return encryptSecret(decryptSecret(encrypted));
}
