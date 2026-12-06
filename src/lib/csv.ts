// ---------------------------------------------------------------------------
// Tiny CSV helpers shared by the SQL result views (Output tab + table cards).
// ---------------------------------------------------------------------------

export type CsvValue = string | number | null;

/** Serialize columns + rows to RFC-4180-ish CSV (quotes, commas, newlines). */
export function toCsv(columns: string[], rows: CsvValue[][]): string {
  const esc = (v: CsvValue): string => {
    const s = v === null ? "" : String(v);
    return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  };
  return [columns.map(esc).join(","), ...rows.map((r) => r.map(esc).join(","))].join("\n");
}

/** Copy text to the clipboard; returns false when the clipboard is blocked. */
export async function copyText(text: string): Promise<boolean> {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    return false;
  }
}

/** Trigger a client-side download of `text` as a file. */
export function downloadText(text: string, filename: string, mime = "text/csv"): void {
  const blob = new Blob([text], { type: `${mime};charset=utf-8` });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  a.click();
  URL.revokeObjectURL(url);
}
