// ---------------------------------------------------------------------------
// Share helpers: encode the full visualizer state {language, code, playback
// position, breakpoints} into a URL-safe hash fragment so a visualization can
// be restored from a plain link (no server storage needed).
// ---------------------------------------------------------------------------

export interface ShareState {
  /** step index the reader should land on */
  step?: number;
  /** breakpoint line numbers to restore */
  breakpoints?: number[];
}

export interface SharePayload extends ShareState {
  l?: string;
  c?: string;
  /** step index the reader should land on */
  st?: number;
  /** breakpoint line numbers to restore */
  bd?: number[];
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

export function encodeShare(language: string, code: string, state?: ShareState): string {
  const payload: SharePayload = { l: language, c: code };
  if (state?.step != null && Number.isFinite(state.step) && state.step > 0) {
    payload.st = Math.floor(state.step);
  }
  if (state?.breakpoints && state.breakpoints.length > 0) {
    payload.bd = state.breakpoints.filter((n) => Number.isFinite(n)).map(Math.floor);
  }
  const json = JSON.stringify(payload);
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

export function buildShareUrl(language: string, code: string, state?: ShareState): string {
  const base = typeof window === "undefined" ? "" : window.location.origin + window.location.pathname;
  return `${base}#s=${encodeShare(language, code, state)}`;
}
