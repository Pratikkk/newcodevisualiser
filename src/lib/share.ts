// ---------------------------------------------------------------------------
// Share helpers: encode {language, code} into a URL-safe hash fragment so a
// visualization can be restored from a plain link (no server storage needed).
// ---------------------------------------------------------------------------

export interface SharePayload {
  l?: string;
  c?: string;
}

function toBase64Url(bytes: Uint8Array): string {
  let bin = "";
  for (const b of bytes) bin += String.fromCharCode(b);
  return btoa(bin).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

function fromBase64Url(s: string): Uint8Array {
  let b64 = s.replace(/-/g, "+").replace(/_/g, "/");
  while (b64.length % 4 !== 0) b64 += "=";
  const bin = atob(b64);
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  return bytes;
}

export function encodeShare(language: string, code: string): string {
  const json = JSON.stringify({ l: language, c: code } satisfies SharePayload);
  return toBase64Url(new TextEncoder().encode(json));
}

export function decodeShare(hash: string): SharePayload | null {
  if (!hash) return null;
  try {
    const json = new TextDecoder().decode(fromBase64Url(hash));
    const payload = JSON.parse(json) as SharePayload;
    if (typeof payload.c !== "string" || payload.c.length === 0) return null;
    return payload;
  } catch {
    return null;
  }
}

export function buildShareUrl(language: string, code: string): string {
  const base = typeof window === "undefined" ? "" : window.location.origin + window.location.pathname;
  return `${base}#s=${encodeShare(language, code)}`;
}
