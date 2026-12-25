# Bring-Your-Own-AI-Key (BYOK) — Design & Implementation

This document summarizes how the Code Visualizer app can let users connect their own AI provider keys so they pay for their own AI usage and choose their model/provider, while the app keeps a free AI tier as fallback.

## Current state (before BYOK)

Six API routes call AI, and every one hard-codes the app-managed SDK:

| Route | Purpose | AI used |
|-------|---------|---------|
| `/api/explain` | Tutor overview / step explanation | `ZAI.create()` |
| `/api/complexity` | Big-O explanation | `ZAI.create()` |
| `/api/quiz` | MCQ quiz generation | `ZAI.create()` |
| `/api/analyze` | AI-simulated step trace | `ZAI.create()` (via `ai-analyze.ts`) |
| `/api/execute` | Hybrid compile/run + background trace job | `ZAI.create()` (via `ai-jobs.ts`) |
| `/api/trace-ai` | Poll background trace job | (reads in-memory job) |

`ZAI` = `z-ai-web-dev-sdk` — the app pays for all of it. There is no auth system yet (next-auth is a dependency but unused), and Prisma has `User`/`Post` on SQLite.

## What BYOK changes

Users can store an API key (OpenAI, DeepSeek, Google, Anthropic via a compatible proxy, or any OpenAI-compatible endpoint) tied to their account. Requests resolve the AI client in this order:

1. **Per-request transient key** (`x-byok-api-key` header) — never stored. Used by the "Test this key" flow.
2. **User's stored key** (decrypted at request time from the DB) — least-recently-used first.
3. **App fallback** (`ZAI`) — app pays, no key required.

Every route that used `ZAI.create()` now calls `getAiClient(req)` and uses the resolved client. Responses include `aiSource` (`"user"` | `"fallback"`) and `aiProvider` so the UI can show whose key served the request.

## Files

### New files

- `src/lib/encryption.ts` — AES-256-GCM at-rest encryption for stored keys. Format `v1:base64(iv || ciphertext || tag)`. Requires `AI_KEY_ENCRYPTION_KEY` (32 random bytes, base64 or hex); refuses to store keys without it. Exposes `encryptSecret`, `decryptSecret`, `maskSecret`, `rotateSecret`.
- `src/lib/ai-client.ts` — Unified client. `getAiClient(req)` implements the resolution order above. Returns an OpenAI-compatible client for user keys, or a `ZaiClient` wrapper for the fallback. Exposes `ResolvedClient` with the same `chat.completions.create({model, messages, thinking})` shape the routes already use.
- `src/lib/ai-key.ts` — Server-side CRUD over Prisma: `upsertAiKey`, `listAiKeys` (metadata only, no plaintext), `deleteAiKey`, `getDecryptedAiKey`.
- `src/app/api/ai-keys/route.ts` — `GET`/`POST`/`DELETE` for a user's keys. Identifies the user via `x-byok-user-id` header (demo stand-in; swap for next-auth session).
- `src/app/settings/ai-keys/page.tsx` — Settings UI: add/edit/remove keys, masked-prefix display, test-the-typed-key button, per-provider base URL / model fields.

### Modified files

- `prisma/schema.prisma` — Added `AiKey` model (provider, name, keyPrefix, encryptedKey, baseUrl, model, lastUsedAt) linked to `User` with cascade delete and indexes on `userId` + `provider`.
- `src/app/api/explain/route.ts`, `/api/complexity`, `/api/quiz` — Swapped `ZAI.create()` for `getAiClient(req)`; echo `aiSource`/`aiProvider`/`x-ai-key-prefix` in the response.
- `src/lib/ai-analyze.ts` — `analyzeTraceAi(...)` now accepts an optional 5th `client` param. When supplied it uses the BYOK-resolved client; otherwise the ZAI fallback (unchanged behavior). Added `createAiCompletion` helper.
- `src/app/api/analyze/route.ts` — Resolves and passes the client to `analyzeTraceAi`.
- `src/app/page.tsx` — Added a settings (key) button in the header linking to `/settings/ai-keys`.
- `.env.example` — Documents `AI_KEY_ENCRYPTION_KEY` (required for key storage).

## Security considerations

- **Never log or return plaintext keys.** Only masked prefix (`sk-…abcd`) is stored (`keyPrefix`) and shown.
- **Encryption key must be protected.** `AI_KEY_ENCRYPTION_KEY` is a deployment secret. Rotating it makes previously stored keys undecryptable (they'd need re-entry). `rotateSecret` exists for re-encryption on key rotation.
- **No auth yet.** The CRUD route trusts `x-byok-user-id`. Before production, wire next-auth (`getServerSession`) and use `session.user.id`. next-auth is already a dependency.
- **Transient header key** is only honored for the lifetime of one request and never persisted.
- **SQLite + Prisma** is fine for a single-server deployment; for multi-instance, the in-memory job store in `ai-jobs.ts` would need an external store (out of scope for BYOK itself).

## What's still needed to run it

1. Install dependencies: `bun install` (or `npm install`) — `node_modules` is not present in the workspace.
2. Generate Prisma client: `bun db:generate`, then push the schema: `bun db:push` (creates the `AiKey` table).
3. Set `AI_KEY_ENCRYPTION_KEY`: `openssl rand -base64 32` and add to `.env`.
4. Wire auth: replace `x-byok-user-id` with a next-auth session in `src/app/api/ai-keys/route.ts` and `src/lib/ai-client.ts`.
5. Extend BYOK to the heavy trace path (`/api/execute` → `ai-jobs.ts` background job). That path runs without an active `req`, so the user context must be threaded into the job (`createAiTraceJob({..., userId})`) before `analyzeTraceAi` can use a stored key. Documented as a known gap.
6. Build & start: `bun build` then `bun start`.

## Decision summary

| Question | Answer |
|----------|--------|
| Who pays? | The user with their key; app covers free-tier fallback via ZAI |
| Which providers? | OpenAI, DeepSeek, Google, Anthropic, any OpenAI-compatible endpoint |
| Key storage | Encrypted at rest (AES-256-GCM) in SQLite via Prisma |
| Fallback behavior | Graceful — ZAI if no key or if decryption fails |
| Where to try it | `/settings/ai-keys` (header button on the app) |
