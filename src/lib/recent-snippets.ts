import { SAMPLES } from "@/lib/samples";

// ---------------------------------------------------------------------------
// Recently visualised snippets — a small, localStorage-backed history of what
// the user has run through the visualizer, across every language. Entries are
// deduplicated (same language + same code = one entry, bumped to the top) and
// capped so the list never grows unbounded.
// ---------------------------------------------------------------------------

export interface RecentSnippet {
  /** stable id (random) so removal works even for duplicate titles */
  id: string;
  language: string;
  code: string;
  /** short human title derived from the first meaningful line (or sample name) */
  title: string;
  /** last visualised timestamp (epoch ms) */
  ts: number;
  /** did the last visualisation produce a usable trace? */
  ok: boolean;
  /** step count of the last visualisation */
  steps: number;
}

const KEY = "cv-recent-snippets";
const CAP = 15;

export function loadRecentSnippets(): RecentSnippet[] {
  if (typeof window === "undefined") return [];
  try {
    const raw = window.localStorage.getItem(KEY);
    if (!raw) return [];
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed
      .filter(
        (e): e is RecentSnippet =>
          !!e &&
          typeof (e as RecentSnippet).id === "string" &&
          typeof (e as RecentSnippet).language === "string" &&
          typeof (e as RecentSnippet).code === "string" &&
          typeof (e as RecentSnippet).title === "string",
      )
      .slice(0, CAP);
  } catch {
    return [];
  }
}

export function persistRecentSnippets(list: RecentSnippet[]): void {
  try {
    window.localStorage.setItem(KEY, JSON.stringify(list.slice(0, CAP)));
  } catch {
    /* storage full or blocked — history just won't persist */
  }
}

/** a stable-ish fingerprint for deduplication: language + whitespace-normalised code */
function fingerprint(language: string, code: string): string {
  return `${language}::${code.replace(/\s+/g, " ").trim()}`;
}

/**
 * Derive a short display title for a snippet:
 * 1. an exact match with a built-in sample uses the sample's name,
 * 2. otherwise the first meaningful (non-comment, non-empty) line.
 */
export function deriveSnippetTitle(code: string, language: string): string {
  const sample = SAMPLES.find(
    (s) => s.language === language && s.code.replace(/\s+/g, " ").trim() === code.replace(/\s+/g, " ").trim(),
  );
  if (sample) return sample.name;

  const commentPrefixes: Record<string, string[]> = {
    javascript: ["//", "/*"],
    java: ["//", "/*"],
    cpp: ["//", "/*"],
    go: ["//", "/*"],
    ruby: ["#"],
    python: ["#"],
    sql: ["--"],
  };
  const prefixes = commentPrefixes[language] ?? ["//", "#", "--"];
  const firstLine = code
    .split("\n")
    .map((l) => l.trim())
    .find((l) => l.length > 0 && !prefixes.some((p) => l.startsWith(p)));
  const title = (firstLine ?? "(empty)").replace(/\s+/g, " ").trim();
  return title.length > 64 ? `${title.slice(0, 61)}…` : title;
}

/**
 * Insert (or bump) a snippet in the history. Returns the new list; the caller
 * is responsible for persisting it.
 */
export function addRecentSnippet(
  list: RecentSnippet[],
  entry: { language: string; code: string; ok: boolean; steps: number },
): RecentSnippet[] {
  if (!entry.code.trim()) return list;
  const fp = fingerprint(entry.language, entry.code);
  const rest = list.filter((s) => fingerprint(s.language, s.code) !== fp);
  const next: RecentSnippet = {
    id: `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`,
    language: entry.language,
    code: entry.code,
    title: deriveSnippetTitle(entry.code, entry.language),
    ts: Date.now(),
    ok: entry.ok,
    steps: entry.steps,
  };
  return [next, ...rest].slice(0, CAP);
}

export function removeRecentSnippet(list: RecentSnippet[], id: string): RecentSnippet[] {
  return list.filter((s) => s.id !== id);
}

/** "just now" / "2m ago" / "3h ago" / "5d ago" — compact for the badge row */
export function relativeTime(ts: number): string {
  const diff = Math.max(0, Date.now() - ts);
  const mins = Math.floor(diff / 60_000);
  if (mins < 1) return "just now";
  if (mins < 60) return `${mins}m ago`;
  const hours = Math.floor(mins / 60);
  if (hours < 24) return `${hours}h ago`;
  const days = Math.floor(hours / 24);
  if (days < 30) return `${days}d ago`;
  return new Date(ts).toLocaleDateString();
}
