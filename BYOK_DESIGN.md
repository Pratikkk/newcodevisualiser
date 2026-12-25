# Bring Your Own AI Key

The app is published as a Next.js static export on GitHub Pages. Static hosting
has no request-time server, so BYOK requests go directly from the browser to
the selected AI provider.

## User flow

1. Open **Settings → AI Keys**.
2. Select OpenAI, DeepSeek, NVIDIA NIM, or a custom OpenAI-compatible endpoint.
3. Paste a key, choose a model, and optionally test the connection.
4. Add the key. It is immediately active in the current tab.
5. Reloading or closing the tab clears all keys; add them again for a later
   session.

## Key handling and limits

- Keys live in a JavaScript `Map` in tab memory only. They are not written to
  `localStorage`, IndexedDB, cookies, or the app's database.
- Requests containing program code and the selected key go directly from the
  browser to the provider over HTTPS. The app does not proxy those requests.
- Only OpenAI-compatible chat-completions endpoints are supported by this
  browser integration. NVIDIA NIM uses `https://integrate.api.nvidia.com/v1`;
  enter a model ID from the NVIDIA NIM catalog. The selected provider must
  allow browser CORS requests.
- A static app cannot provide server-side at-rest encryption or protect a key
  from scripts/extensions running in the page while the tab is open. Use a
  restricted provider key and revoke it when no longer needed.
- Older versions stored an obfuscated key under `cv_ai_keys_v1` in
  `localStorage`. Opening Settings removes that legacy value; if browser
  storage is blocked, clear this site's storage manually before adding a key.

## If persistent keys are needed

Move off static hosting to a server deployment. Add real user authentication,
store keys encrypted with envelope encryption backed by a managed KMS, scope
every key operation to the authenticated user, and never return or log
plaintext keys. Do not treat browser storage obfuscation or a key embedded in
the static build as encryption.

## Environment files

`.env` is local-only. Commit `.env.example` with placeholders, never provider
keys or deployment secrets. GitHub Pages BYOK does not need
`AI_KEY_ENCRYPTION_KEY` or `NEXTAUTH_SECRET`.
