"use client";

// ---------------------------------------------------------------------------
// SqlLearnPanel — the SQL learning lab (visible in SQL mode, "Learn" tab).
//
// Three sections:
//   • Cheat sheet — searchable syntax reference; every example loads straight
//     into the editor for step-through visualization.
//   • Challenges — graded "write this query" exercises on a fixed practice
//     schema. The learner's SELECT runs through the mini engine locally and
//     is auto-checked against the expected rows, with progressive hints and
//     a reference solution.
//   • Explain query — plain-English, clause-by-clause breakdown of the
//     statement currently on the visualization timeline.
// ---------------------------------------------------------------------------

import { useMemo, useState } from "react";
import { runSqlScript } from "@/lib/sql-engine";
import {
  CHEAT_SHEET,
  CHALLENGE_SETUP,
  SQL_CHALLENGES,
  rowsMatch,
  type SqlChallenge,
} from "@/lib/sql-challenges";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import { Textarea } from "@/components/ui/textarea";
import {
  BookOpen,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  CircleHelp,
  Copy,
  FlaskConical,
  GraduationCap,
  Lightbulb,
  ListTree,
  Lock,
  Search,
  Send,
  Wand2,
  XCircle,
} from "lucide-react";
import { useToast } from "@/hooks/use-toast";

const DIFF_STYLE: Record<string, string> = {
  easy: "bg-emerald-100 dark:bg-emerald-900/40 text-emerald-700 dark:text-emerald-300",
  medium: "bg-amber-100 dark:bg-amber-900/40 text-amber-700 dark:text-amber-300",
  hard: "bg-rose-100 dark:bg-rose-900/40 text-rose-700 dark:text-rose-300",
};

interface CheckState {
  ok: boolean;
  msg: string;
}

/* -------------------------------------------------------------------------- */
/* Cheat sheet                                                                */
/* -------------------------------------------------------------------------- */

function CheatSheet({ onLoad }: { onLoad: (code: string) => void }) {
  const { toast } = useToast();
  const [q, setQ] = useState("");
  const entries = useMemo(() => {
    const needle = q.trim().toLowerCase();
    if (!needle) return CHEAT_SHEET;
    return CHEAT_SHEET.filter((e) =>
      `${e.title} ${e.syntax} ${e.why} ${e.example}`.toLowerCase().includes(needle),
    );
  }, [q]);

  return (
    <div className="flex h-full min-h-0 flex-col gap-2" aria-label="SQL cheat sheet">
      <div className="relative">
        <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-zinc-400 dark:text-zinc-500" aria-hidden />
        <Input
          value={q}
          onChange={(e) => setQ(e.target.value)}
          placeholder="Search syntax — try join, group, where…"
          className="h-8 bg-white dark:bg-zinc-900 pl-8 text-xs"
          aria-label="Search the cheat sheet"
        />
      </div>
      <div className="-mr-1 min-h-0 flex-1 space-y-2 overflow-y-auto pr-1 fc-scroll" data-testid="cheat-list">
        {entries.length === 0 && (
          <p className="py-6 text-center text-xs text-zinc-400 dark:text-zinc-500">Nothing matches “{q}”.</p>
        )}
        {entries.map((e) => (
          <details
            key={e.id}
            className="group rounded-lg border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-900 open:shadow-sm"
          >
            <summary className="flex cursor-pointer list-none items-center gap-2 px-3 py-2 text-xs font-semibold text-zinc-700 dark:text-zinc-200 [&::-webkit-details-marker]:hidden">
              <ChevronRight className="h-3.5 w-3.5 shrink-0 text-zinc-400 dark:text-zinc-500 transition-transform group-open:rotate-90" aria-hidden />
              <span className="min-w-0 flex-1 truncate">{e.title}</span>
              <BookOpen className="h-3.5 w-3.5 shrink-0 text-emerald-500" aria-hidden />
            </summary>
            <div className="border-t border-zinc-100 dark:border-zinc-800/70 px-3 py-2.5">
              <code className="mb-2 block overflow-x-auto rounded-md bg-zinc-900 px-2.5 py-1.5 font-mono text-[11px] text-emerald-300">
                {e.syntax}
              </code>
              <p className="mb-2 text-[11px] leading-relaxed text-zinc-600 dark:text-zinc-300">{e.why}</p>
              <pre className="mb-2 max-h-40 overflow-auto rounded-md border border-zinc-200 dark:border-zinc-800 bg-zinc-50 dark:bg-zinc-900/40 px-2.5 py-1.5 font-mono text-[10px] leading-relaxed text-zinc-700 dark:text-zinc-200 fc-scroll" aria-label={`Example for ${e.title}`}>
                {e.example}
              </pre>
              <div className="flex gap-1.5">
                <Button
                  size="sm"
                  className="h-7 bg-emerald-600 px-2 text-[11px] text-white hover:bg-emerald-700"
                  onClick={() => onLoad(e.example)}
                  aria-label={`Load the ${e.title} example into the editor`}
                >
                  <Wand2 className="h-3 w-3" aria-hidden />
                  Try it in the editor
                </Button>
                <Button
                  size="sm"
                  variant="outline"
                  className="h-7 px-2 text-[11px]"
                  onClick={async () => {
                    try {
                      await navigator.clipboard.writeText(e.example);
                      toast({ title: "Example copied" });
                    } catch {
                      toast({ title: "Copy failed", description: "Select the text and copy manually." });
                    }
                  }}
                  aria-label={`Copy the ${e.title} example`}
                >
                  <Copy className="h-3 w-3" aria-hidden />
                </Button>
              </div>
            </div>
          </details>
        ))}
      </div>
    </div>
  );
}

/* -------------------------------------------------------------------------- */
/* Challenges                                                                 */
/* -------------------------------------------------------------------------- */

function Challenges({
  solvedIds,
  onSolved,
  onLoad,
}: {
  solvedIds: string[];
  onSolved: (id: string) => void;
  onLoad: (code: string) => void;
}) {
  const [drafts, setDrafts] = useState<Record<string, string>>({});
  const [checks, setChecks] = useState<Record<string, CheckState>>({});
  const [hintsShown, setHintsShown] = useState<Record<string, number>>({});
  const [solutionShown, setSolutionShown] = useState<Record<string, boolean>>({});
  const [openId, setOpenId] = useState<string>(SQL_CHALLENGES[0]?.id ?? "");
  const done = solvedIds.length;

  const check = (ch: SqlChallenge) => {
    const draft = (drafts[ch.id] ?? "").trim();
    if (!draft) {
      setChecks((c) => ({ ...c, [ch.id]: { ok: false, msg: "Write your query in the box first." } }));
      return;
    }
    const run = runSqlScript(`${CHALLENGE_SETUP}\n\n${draft}`);
    if (run.error) {
      setChecks((c) => ({ ...c, [ch.id]: { ok: false, msg: `The script failed: ${run.error!.message}` } }));
      return;
    }
    const sel = [...run.steps].reverse().find((s) => s.kind === "select");
    if (!sel?.resultRows) {
      setChecks((c) => ({
        ...c,
        [ch.id]: { ok: false, msg: "The script ran, but it needs a SELECT so the result can be checked." },
      }));
      return;
    }
    if (rowsMatch(sel.resultRows, ch.expectedRows, ch.ordered)) {
      setChecks((c) => ({
        ...c,
        [ch.id]: { ok: true, msg: `Correct! Your query returned all ${sel.resultRows!.length} expected rows.` },
      }));
      if (!solvedIds.includes(ch.id)) onSolved(ch.id);
    } else {
      setChecks((c) => ({
        ...c,
        [ch.id]: {
          ok: false,
          msg: `Not quite yet — got ${sel.resultRows!.length} row${sel.resultRows!.length === 1 ? "" : "s"} but ${ch.expectedRows.length} are expected (column names are ignored, values and${ch.ordered ? " order" : " duplicates"} matter).`,
        },
      }));
    }
  };

  return (
    <div className="flex h-full min-h-0 flex-col gap-2" aria-label="SQL query challenges">
      <div className="flex items-center gap-2 rounded-lg border border-emerald-200 dark:border-emerald-900 bg-emerald-50/60 dark:bg-emerald-950/40 px-3 py-2">
        <GraduationCap className="h-4 w-4 shrink-0 text-emerald-600 dark:text-emerald-400" aria-hidden />
        <p className="min-w-0 flex-1 text-[11px] leading-snug text-emerald-800 dark:text-emerald-300">
          Write each query against the practice database (students, courses, enrollments). Every
          solution earns <span className="font-bold">25 XP</span> — 3 of them unlock an achievement.
        </p>
        <Badge className="shrink-0 bg-emerald-600 font-mono text-white" aria-label={`${done} of ${SQL_CHALLENGES.length} challenges solved`}>
          {done}/{SQL_CHALLENGES.length}
        </Badge>
      </div>
      <div className="-mr-1 min-h-0 flex-1 space-y-1.5 overflow-y-auto pr-1 fc-scroll" data-testid="challenge-list">
        {SQL_CHALLENGES.map((ch, i) => {
          const solved = solvedIds.includes(ch.id);
          const open = openId === ch.id;
          const hintCount = hintsShown[ch.id] ?? 0;
          return (
            <div
              key={ch.id}
              className={`rounded-lg border bg-white dark:bg-zinc-900 transition-colors ${open ? "border-emerald-300 dark:border-emerald-800 shadow-sm" : "border-zinc-200 dark:border-zinc-800"}`}
            >
              <button
                onClick={() => setOpenId(open ? "" : ch.id)}
                className="flex w-full items-center gap-2 px-3 py-2 text-left"
                aria-expanded={open}
                aria-label={`Challenge ${i + 1}: ${ch.title}${solved ? " (solved)" : ""}`}
              >
                {open ? (
                  <ChevronDown className="h-3.5 w-3.5 shrink-0 text-zinc-400 dark:text-zinc-500" aria-hidden />
                ) : (
                  <ChevronRight className="h-3.5 w-3.5 shrink-0 text-zinc-400 dark:text-zinc-500" aria-hidden />
                )}
                <span className="min-w-0 flex-1 truncate text-xs font-semibold text-zinc-700 dark:text-zinc-200">
                  {i + 1}. {ch.title}
                </span>
                <span className={`shrink-0 rounded-full px-1.5 py-0.5 text-[9px] font-bold uppercase ${DIFF_STYLE[ch.difficulty]}`}>
                  {ch.difficulty}
                </span>
                {solved && <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-600 dark:text-emerald-400" aria-label="solved" />}
              </button>
              {open && (
                <div className="border-t border-zinc-100 dark:border-zinc-800/70 px-3 py-2.5">
                  <p className="mb-2 text-[11px] leading-relaxed text-zinc-600 dark:text-zinc-300">{ch.prompt}</p>
                  <Textarea
                    value={drafts[ch.id] ?? ""}
                    onChange={(e) => setDrafts((d) => ({ ...d, [ch.id]: e.target.value }))}
                    rows={3}
                    spellCheck={false}
                    placeholder="Write your SQL query here…"
                    className="resize-none bg-white dark:bg-zinc-900 font-mono text-[11px]"
                    aria-label={`Query for challenge ${i + 1}`}
                  />
                  <div className="mt-2 flex flex-wrap items-center gap-1.5">
                    <Button
                      size="sm"
                      className="h-7 bg-emerald-600 px-2 text-[11px] text-white hover:bg-emerald-700"
                      onClick={() => check(ch)}
                      aria-label={`Check the query for challenge ${i + 1}`}
                    >
                      <Send className="h-3 w-3" aria-hidden />
                      Check
                    </Button>
                    <Button
                      size="sm"
                      variant="outline"
                      className="h-7 px-2 text-[11px]"
                      disabled={hintCount >= ch.hints.length}
                      onClick={() =>
                        setHintsShown((h) => ({ ...h, [ch.id]: Math.min((h[ch.id] ?? 0) + 1, ch.hints.length) }))
                      }
                      aria-label={`Reveal a hint for challenge ${i + 1} (${ch.hints.length - hintCount} left)`}
                    >
                      <Lightbulb className="h-3 w-3 text-amber-500" aria-hidden />
                      Hint ({ch.hints.length - hintCount})
                    </Button>
                    <Button
                      size="sm"
                      variant="ghost"
                      className="h-7 px-2 text-[11px] text-zinc-500 dark:text-zinc-400"
                      onClick={() => setSolutionShown((s) => ({ ...s, [ch.id]: !s[ch.id] }))}
                      aria-expanded={!!solutionShown[ch.id]}
                      aria-label="Toggle the reference solution"
                    >
                      {solutionShown[ch.id] ? <Lock className="h-3 w-3" aria-hidden /> : <CircleHelp className="h-3 w-3" aria-hidden />}
                      Solution
                    </Button>
                    <Button
                      size="sm"
                      variant="ghost"
                      className="h-7 px-2 text-[11px] text-zinc-500 dark:text-zinc-400"
                      onClick={() => onLoad(`${CHALLENGE_SETUP}\n\n${solutionShown[ch.id] ? ch.solution : drafts[ch.id] || ch.solution}`)}
                      aria-label={`Open challenge ${i + 1} in the editor`}
                      title="Load the practice database and this query into the editor to step through it"
                    >
                      <Wand2 className="h-3 w-3" aria-hidden />
                      Editor
                    </Button>
                  </div>
                  {hintCount > 0 && (
                    <ul className="mt-2 space-y-1" aria-label="Hints">
                      {ch.hints.slice(0, hintCount).map((h, hi) => (
                        <li key={hi} className="flex gap-1.5 rounded-md bg-amber-50 dark:bg-amber-950/40 px-2 py-1 text-[11px] leading-snug text-amber-800 dark:text-amber-300">
                          <Lightbulb className="mt-0.5 h-3 w-3 shrink-0 text-amber-500" aria-hidden />
                          {h}
                        </li>
                      ))}
                    </ul>
                  )}
                  {solutionShown[ch.id] && (
                    <div className="mt-2">
                      <code className="block overflow-x-auto rounded-md bg-zinc-900 px-2.5 py-1.5 font-mono text-[11px] text-sky-300">
                        {ch.solution}
                      </code>
                    </div>
                  )}
                  {checks[ch.id] && (
                    <div
                      role="status"
                      className={`mt-2 flex items-start gap-1.5 rounded-md px-2.5 py-1.5 text-[11px] leading-snug ${
                        checks[ch.id].ok
                          ? "bg-emerald-50 text-emerald-800 dark:bg-emerald-950/40 dark:text-emerald-300 ring-1 ring-emerald-200 dark:ring-emerald-900"
                          : "bg-rose-50 text-rose-700 dark:bg-rose-950/40 dark:text-rose-300 ring-1 ring-rose-200 dark:ring-rose-900"
                      }`}
                      aria-live="polite"
                    >
                      {checks[ch.id].ok ? (
                        <CheckCircle2 className="mt-0.5 h-3.5 w-3.5 shrink-0 text-emerald-600 dark:text-emerald-400" aria-hidden />
                      ) : (
                        <XCircle className="mt-0.5 h-3.5 w-3.5 shrink-0 text-rose-500" aria-hidden />
                      )}
                      {checks[ch.id].msg}
                    </div>
                  )}
                </div>
              )}
            </div>
          );
        })}
      </div>
    </div>
  );
}

/* -------------------------------------------------------------------------- */
/* Explain the current statement, clause by clause                            */
/* -------------------------------------------------------------------------- */

const CLAUSE_DOCS: { kw: string; doc: string }[] = [
  { kw: "CREATE TABLE", doc: "Defines a new table: its columns, their types and constraints (PRIMARY KEY, UNIQUE, REFERENCES…)." },
  { kw: "DROP TABLE", doc: "Deletes the whole table along with all of its rows." },
  { kw: "INSERT INTO", doc: "Adds new rows to a table — the VALUES list supplies one value per column." },
  { kw: "VALUES", doc: "The actual data for each new row, wrapped in parentheses and separated by commas." },
  { kw: "UPDATE", doc: "Changes values in existing rows. Without a WHERE it would rewrite every row!" },
  { kw: "SET", doc: "The new value assignments for the rows being updated." },
  { kw: "DELETE FROM", doc: "Removes rows that match the WHERE condition — without WHERE, every row goes." },
  { kw: "SELECT DISTINCT", doc: "Chooses columns, then collapses duplicate rows so each combination appears once." },
  { kw: "SELECT", doc: "Chooses which columns (or aggregate results) appear in the output." },
  { kw: "DISTINCT", doc: "Collapses duplicate rows so each combination appears exactly once." },
  { kw: "FROM", doc: "The table the rows come from." },
  { kw: "INNER JOIN", doc: "Pairs rows of two tables where the ON condition matches — unmatched rows disappear." },
  { kw: "LEFT JOIN", doc: "Keeps every left-table row; right-table gaps are filled with NULLs." },
  { kw: "RIGHT JOIN", doc: "Keeps every right-table row; left-table gaps are filled with NULLs." },
  { kw: "JOIN", doc: "Pairs rows of two tables where the ON condition matches (INNER by default)." },
  { kw: "ON", doc: "The condition deciding which row pairs belong together — usually key = key." },
  { kw: "WHERE", doc: "Filters individual rows before any grouping happens." },
  { kw: "GROUP BY", doc: "Buckets rows into groups (one per distinct key value); aggregates then produce one row per group." },
  { kw: "HAVING", doc: "Filters whole groups after aggregation — it can use COUNT/SUM/AVG, WHERE cannot." },
  { kw: "ORDER BY", doc: "Sorts the final rows — ASC (default) ascending, DESC descending." },
  { kw: "LIMIT", doc: "Keeps only the first n rows after sorting." },
];

function ExplainQuery({ sql }: { sql?: string }) {
  const segments = useMemo(() => {
    if (!sql?.trim()) return [];
    // match the longest keywords first so "LEFT JOIN" wins over "JOIN"
    const kws = CLAUSE_DOCS.map((c) => c.kw).sort((a, b) => b.length - a.length);
    const re = new RegExp(`\\b(${kws.map((k) => k.replace(/ /g, "\\s+")).join("|")})\\b`, "gi");
    const out: { kw: string; text: string }[] = [];
    let last = 0;
    for (const m of sql.matchAll(re)) {
      const idx = m.index ?? 0;
      const before = sql.slice(last, idx).trim();
      const kw = m[0].toUpperCase().replace(/\s+/g, " ");
      if (before && out.length > 0) out[out.length - 1].text += ` ${before}`;
      else if (before && out.length === 0) out.push({ kw: "", text: before });
      out.push({ kw, text: "" });
      last = idx + m[0].length;
    }
    const tail = sql.slice(last).replace(/;+$/, "").trim();
    if (tail && out.length > 0) out[out.length - 1].text += ` ${tail}`;
    else if (tail) out.push({ kw: "", text: tail });
    return out.filter((s) => s.kw || s.text);
  }, [sql]);

  if (!sql?.trim()) {
    return (
      <p className="p-3 text-xs text-zinc-400 dark:text-zinc-500">
        Run a SQL script and step to a statement — each clause gets a plain-English explanation here.
      </p>
    );
  }

  return (
    <div className="flex h-full min-h-0 flex-col gap-2" aria-label="Plain-English query explanation">
      <div className="flex items-center gap-2 rounded-lg border border-sky-200 dark:border-sky-900 bg-sky-50/60 dark:bg-sky-950/40 px-3 py-2">
        <ListTree className="h-4 w-4 shrink-0 text-sky-600 dark:text-sky-400" aria-hidden />
        <p className="min-w-0 flex-1 text-[11px] leading-snug text-sky-800 dark:text-sky-300">
          What each clause of the current statement actually does. Clause order matters: FROM → WHERE →
          GROUP BY → HAVING → SELECT → ORDER BY → LIMIT.
        </p>
      </div>
      <div className="-mr-1 min-h-0 flex-1 space-y-1.5 overflow-y-auto pr-1 fc-scroll" data-testid="explain-list">
        {segments.map((s, i) => {
          const doc = CLAUSE_DOCS.find((c) => c.kw === s.kw);
          return (
            <div key={i} className="rounded-lg border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-900 px-3 py-2">
              {s.kw ? (
                <>
                  <code className="mb-1 inline-block rounded bg-sky-100 dark:bg-sky-900/40 px-1.5 py-0.5 font-mono text-[11px] font-bold text-sky-800 dark:text-sky-300">
                    {s.kw}
                  </code>
                  <p className="text-[11px] leading-relaxed text-zinc-600 dark:text-zinc-300">{doc?.doc ?? ""}</p>
                  {s.text.trim() && (
                    <p className="mt-1 border-l-2 border-zinc-200 dark:border-zinc-800 pl-2 font-mono text-[10px] leading-relaxed text-zinc-500 dark:text-zinc-400">
                      {s.text.trim()}
                    </p>
                  )}
                </>
              ) : (
                <p className="font-mono text-[11px] text-zinc-500 dark:text-zinc-400">{s.text.trim()}</p>
              )}
            </div>
          );
        })}
      </div>
    </div>
  );
}

/* -------------------------------------------------------------------------- */
/* Main panel                                                                 */
/* -------------------------------------------------------------------------- */

export function SqlLearnPanel({
  currentSql,
  solvedIds,
  onSolved,
  onLoad,
}: {
  /** SQL text of the statement currently shown on the timeline */
  currentSql?: string;
  /** ids of already-solved challenges (from learning progress) */
  solvedIds: string[];
  /** called once when a challenge is first solved (awards XP) */
  onSolved: (id: string) => void;
  /** load code into the editor and visualize it */
  onLoad: (code: string) => void;
}) {
  return (
    <Tabs defaultValue="challenges" className="flex h-full min-h-0 flex-col gap-2">
      <TabsList className="h-8 w-fit shrink-0">
        <TabsTrigger value="challenges" className="gap-1 px-2.5 text-[11px]" title="Practice queries">
          <FlaskConical className="h-3 w-3" aria-hidden />
          Challenges
        </TabsTrigger>
        <TabsTrigger value="cheatsheet" className="gap-1 px-2.5 text-[11px]" title="Syntax reference">
          <BookOpen className="h-3 w-3" aria-hidden />
          Cheat sheet
        </TabsTrigger>
        <TabsTrigger value="explain" className="gap-1 px-2.5 text-[11px]" title="Explain the current statement">
          <ListTree className="h-3 w-3" aria-hidden />
          Explain
        </TabsTrigger>
      </TabsList>
      <TabsContent value="challenges" className="mt-0 min-h-0 flex-1 data-[state=inactive]:hidden">
        <Challenges solvedIds={solvedIds} onSolved={onSolved} onLoad={onLoad} />
      </TabsContent>
      <TabsContent value="cheatsheet" className="mt-0 min-h-0 flex-1 data-[state=inactive]:hidden">
        <CheatSheet onLoad={onLoad} />
      </TabsContent>
      <TabsContent value="explain" className="mt-0 min-h-0 flex-1 data-[state=inactive]:hidden">
        <ExplainQuery sql={currentSql} />
      </TabsContent>
    </Tabs>
  );
}
