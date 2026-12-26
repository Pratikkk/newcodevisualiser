// ---------------------------------------------------------------------------
// Unified AI client for Bring-Your-Own-Key (BYOK).
//
// Resolution order:
//   1. Per-request key (header x-byok-api-key [+ x-byok-base-url / x-byok-model]) —
//      transient, never stored. Handy for the settings-page "test" flow.
//   2. The signed-in user's stored AiKey (decrypted at request time).
//   3. App fallback: z-ai-web-dev-sdk (ZAI) — no user key, app pays.
//
// All clients expose the same shape the existing routes already use:
//   const client = await getAiClient(req);
//   const completion = await client.chat.completions.create({
//     model, messages, thinking: { type: "disabled" },
//   });
//   completion.choices[0]?.message?.content
// ---------------------------------------------------------------------------

import ZAI, { type CreateChatCompletionBody } from "z-ai-web-dev-sdk";
import { decryptSecret, maskSecret } from "@/lib/encryption";
import { db } from "@/lib/db";

export interface ResolvedClient {
  /** "user" when a user-supplied key was used, "fallback" for ZAI. */
  source: "user" | "fallback";
  /** Masked prefix for audit/logging — never the full key. */
  keyPrefix?: string;
  /** Provider label used (openai / deepseek / custom / zai-fallback). */
  provider: string;
  chat: {
    completions: {
      create: (opts: AiCompletionOpts) => Promise<AiCompletionResponse>;
    };
  };
}

export interface AiCompletionOpts {
  model?: string;
  messages: { role: "system" | "user" | "assistant"; content: string }[];
  thinking?: { type: "disabled" | "enabled" };
  /** OpenAI-compatible sampling knobs (ignored by ZAI fallback). */
  temperature?: number;
  max_tokens?: number;
}

export interface AiMessage { role: string; content: string; }
export interface AiChoice { message: AiMessage; }
export interface AiCompletionResponse { choices: AiChoice[]; }

// ---------------------------------------------------------------------------
// OpenAI-compatible provider (OpenAI, DeepSeek, custom base URL, etc.)
// ---------------------------------------------------------------------------

class OpenAiCompatibleClient {
  private baseUrl: string;
  private apiKey: string;
  private model: string;

  constructor({ apiKey, baseUrl = "https://api.openai.com/v1", model = "gpt-4o-mini" }: {
    apiKey: string; baseUrl?: string; model?: string;
  }) {
    this.apiKey = apiKey;
    this.baseUrl = baseUrl.replace(/\/$/, "");
    this.model = model;
  }

  async create(opts: AiCompletionOpts): Promise<AiCompletionResponse> {
    const model = opts.model ?? this.model;
    const body: Record<string, unknown> = {
      model,
      messages: opts.messages,
      stream: false,
    };
    if (typeof opts.temperature === "number") body.temperature = opts.temperature;
    if (opts.max_tokens) body.max_tokens = opts.max_tokens;
    // ZAI-style thinking is not part of OpenAI chat/completions; pass through
    // only when it won't break strict providers (omitted by default).

    const res = await fetch(`${this.baseUrl}/chat/completions`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${this.apiKey}`,
      },
      body: JSON.stringify(body),
    });

    if (!res.ok) {
      let detail = "";
      try { detail = await res.text(); } catch {}
      throw new Error(`AI provider returned ${res.status}: ${detail.slice(0, 300)}`);
    }
    const data = (await res.json()) as { choices?: unknown[]; error?: unknown };
    if (!data.choices || !Array.isArray(data.choices) || data.choices.length === 0) {
      throw new Error("AI provider returned no choices");
    }
    const first = data.choices[0] as { message?: { content?: string } } | undefined;
    const content = first?.message?.content ?? "";
    return { choices: [{ message: { role: "assistant", content } }] };
  }
}

// ---------------------------------------------------------------------------
// ZAI fallback (app-managed key, no user key required)
// ---------------------------------------------------------------------------

class ZaiClient {
  async create(opts: AiCompletionOpts): Promise<AiCompletionResponse> {
    const zai = await ZAI.create();
    const completion = await zai.chat.completions.create({
      messages: opts.messages,
      thinking: { type: "disabled" },
    } as unknown as CreateChatCompletionBody);
    const content = completion.choices[0]?.message?.content ?? "";
    return { choices: [{ message: { role: "assistant", content } }] };
  }
}

// ---------------------------------------------------------------------------
// Resolution
// ---------------------------------------------------------------------------

function firstUserKeyFromRequest(req: Request): { apiKey: string; baseUrl?: string; model?: string; provider: string } | null {
  const key = req.headers.get("x-byok-api-key");
  if (!key) return null;
  return {
    apiKey: key,
    baseUrl: req.headers.get("x-byok-base-url") || undefined,
    model: req.headers.get("x-byok-model") || undefined,
    provider: "custom",
  };
}

/** Resolve the AI client for a request. `userId` comes from the session (next-auth
 *  once wired up; a demo header `x-byok-user-id` works until then). */
export async function getAiClient(
  req: Request,
  userId?: string,
): Promise<ResolvedClient> {
  // 1) Per-request transient key — highest priority, never stored.
  const transient = firstUserKeyFromRequest(req);
  if (transient) {
    const client = new OpenAiCompatibleClient({
      apiKey: transient.apiKey,
      baseUrl: transient.baseUrl,
      model: transient.model,
    });
    return {
      source: "user",
      keyPrefix: maskSecret(transient.apiKey),
      provider: transient.provider,
      chat: { completions: { create: (o) => client.create(o) } },
    };
  }

  // 2) User's stored key from the database (session userId takes priority over header).
  const effectiveUserId = (userId ?? req.headers.get("x-byok-user-id")) || undefined;
  if (effectiveUserId) {
    return resolveClientForUser(effectiveUserId);
  }

  // 3) App fallback — ZAI, app pays, no user key.
  return fallbackClient();
}

/** Resolve the AI client for a userId (used by background jobs and sessions).
 *  Falls back to ZAI if the user has no key or decryption fails. */
export async function getAiClientForUser(userId: string): Promise<ResolvedClient> {
  return resolveClientForUser(userId);
}

/** Shared resolution logic: try the user's stored key, fall back to ZAI. */
async function resolveClientForUser(userId: string): Promise<ResolvedClient> {
  try {
    const key = await db.aiKey.findFirst({
      where: { userId },
      orderBy: { lastUsedAt: "asc" }, // least-recently-used first (basic rotation hint)
    });
    if (key && key.encryptedKey) {
      const plaintext = decryptSecret(key.encryptedKey);
      const provider = (key.provider ?? "custom").toLowerCase();
      const client = new OpenAiCompatibleClient({
        apiKey: plaintext,
        baseUrl: key.baseUrl ? key.baseUrl : undefined,
        model: key.model ? key.model : undefined,
      });
      // Record last-used (fire-and-forget, don't block the response).
      void db.aiKey.update({
        where: { id: key.id },
        data: { lastUsedAt: new Date() },
      }).catch(() => {});
      return {
        source: "user",
        keyPrefix: key.keyPrefix ?? maskSecret(plaintext),
        provider,
        chat: { completions: { create: (o) => client.create(o) } },
      };
    }
  } catch (e) {
    // If encryption isn't configured or the key is corrupt, fall through to
    // the app fallback rather than failing the whole request.
    console.error("BYOK: could not resolve stored user key:", e instanceof Error ? e.message : e);
  }
  return fallbackClient();
}

/** App fallback — ZAI, app pays, no user key. */
function fallbackClient(): ResolvedClient {
  const client = new ZaiClient();
  return {
    source: "fallback",
    provider: "zai-fallback",
    chat: { completions: { create: (o) => client.create(o) } },
  };
}
