// ---------------------------------------------------------------------------
// Server-side helpers for user-supplied AI keys (BYOK).
// These wrap Prisma + encryption so routes stay thin.
// ---------------------------------------------------------------------------

import { encryptSecret, decryptSecret, maskSecret } from "@/lib/encryption";
import { db } from "@/lib/db";

export type AiProvider = "openai" | "anthropic" | "google" | "deepseek" | "custom";

export interface StoredAiKey {
  id: string;
  provider: string;
  name: string | null;
  keyPrefix: string | null;
  baseUrl: string | null;
  model: string | null;
  createdAt: Date;
  updatedAt: Date;
  lastUsedAt: Date | null;
  /** Never return the plaintext key from here. */
}

/** Validate a provider value. */
export function isValidProvider(p: string): p is AiProvider {
  return ["openai", "anthropic", "google", "deepseek", "custom"].includes(p);
}

/** Store (create or update) a user's AI key. Returns the stored record without plaintext. */
export async function upsertAiKey(args: {
  userId: string;
  provider: string;
  apiKey: string;
  name?: string | null;
  baseUrl?: string | null;
  model?: string | null;
}): Promise<StoredAiKey> {
  if (!args.apiKey || typeof args.apiKey !== "string") {
    throw new Error("apiKey is required");
  }
  if (!isValidProvider(args.provider)) {
    throw new Error(`Unsupported provider: ${args.provider}`);
  }

  const encryptedKey = encryptSecret(args.apiKey);
  const keyPrefix = maskSecret(args.apiKey);

  const existing = await db.aiKey.findFirst({ where: { userId: args.userId, provider: args.provider } });
  if (existing) {
    const updated = await db.aiKey.update({
      where: { id: existing.id },
      data: {
        encryptedKey,
        keyPrefix,
        name: args.name ?? null,
        baseUrl: args.baseUrl ?? null,
        model: args.model ?? null,
        updatedAt: new Date(),
      },
    });
    return toStored(updated);
  }

  const created = await db.aiKey.create({
    data: {
      userId: args.userId,
      provider: args.provider,
      name: args.name ?? null,
      encryptedKey,
      keyPrefix,
      baseUrl: args.baseUrl ?? null,
      model: args.model ?? null,
    },
  });
  return toStored(created);
}

/** List a user's stored keys (metadata only — no plaintext). */
export async function listAiKeys(userId: string): Promise<StoredAiKey[]> {
  const keys = await db.aiKey.findMany({
    where: { userId },
    orderBy: { updatedAt: "desc" },
    select: {
      id: true, provider: true, name: true, keyPrefix: true, baseUrl: true,
      model: true, createdAt: true, updatedAt: true, lastUsedAt: true,
    },
  });
  return keys.map(toStored);
}

/** Delete a user's stored key. */
export async function deleteAiKey(userId: string, keyId: string): Promise<void> {
  await db.aiKey.deleteMany({ where: { id: keyId, userId } });
}

/** Decrypt a user's stored key for use at request time. Throws if missing/corrupt. */
export async function getDecryptedAiKey(userId: string, keyId?: string): Promise<{
  id: string; provider: string; apiKey: string; baseUrl: string | null; model: string | null;
  name: string | null;
}> {
  const where = keyId ? { id: keyId, userId } : { userId };
  const key = await db.aiKey.findFirst({ where });
  if (!key) throw new Error("No AI key found for this user");
  const apiKey = decryptSecret(key.encryptedKey);
  return {
    id: key.id, provider: key.provider, apiKey,
    baseUrl: key.baseUrl ?? null, model: key.model ?? null, name: key.name ?? null,
  };
}

function toStored(k: {
  id: string; provider: string; name: string | null; keyPrefix: string | null;
  baseUrl: string | null; model: string | null; createdAt: Date; updatedAt: Date;
  lastUsedAt: Date | null;
}): StoredAiKey {
  return {
    id: k.id, provider: k.provider, name: k.name, keyPrefix: k.keyPrefix,
    baseUrl: k.baseUrl, model: k.model, createdAt: k.createdAt, updatedAt: k.updatedAt,
    lastUsedAt: k.lastUsedAt,
  };
}
